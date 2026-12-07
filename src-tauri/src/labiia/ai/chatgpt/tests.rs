//! Sign in with ChatGPT against a local stand-in for auth.openai.com: the
//! same discovery, JWKS, token and revocation endpoints, served by a small
//! HTTP server on 127.0.0.1. The vault is the in-memory one, so no test
//! touches the system vault.

use super::identity::{IdentityError, JwksCache, VerifyParams, verify_id_token};
use super::oauth::{PendingAuth, build_authorize_url, callback_redirect_uri, check_discovery, exchange_code, http_client, parse_callback};
use super::session::{Registration, Session, TokenSet};
use super::*;
use crate::labiia::ai::vault::{MemoryStore, read_secret, write_secret};
use base64::Engine;
use ring::rand::SystemRandom;
use ring::signature::{RSA_PKCS1_SHA256, RsaKeyPair, RsaPublicKeyComponents};
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

type Form = HashMap<String, String>;

fn run<F: Future>(future: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(future)
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn now_secs() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

fn now_ms() -> i64 {
    now_secs() * 1000
}

/// Signs test id_tokens with a fixed RSA key kept beside the tests.
struct Signer {
    pair: RsaKeyPair,
}

impl Signer {
    fn new() -> Self {
        Signer { pair: RsaKeyPair::from_pkcs8(include_bytes!("testdata/rsa-test-key.pk8")).unwrap() }
    }

    fn jwks(&self, kid: &str) -> Value {
        let parts = RsaPublicKeyComponents::<Vec<u8>>::from(self.pair.public());
        json!({ "keys": [{ "kty": "RSA", "kid": kid, "alg": "RS256", "use": "sig", "n": b64(&parts.n), "e": b64(&parts.e) }] })
    }

    fn sign(&self, claims: &Value, kid: &str) -> String {
        let head = b64(json!({ "alg": "RS256", "typ": "JWT", "kid": kid }).to_string().as_bytes());
        let body = b64(claims.to_string().as_bytes());
        let input = format!("{head}.{body}");
        let mut signature = vec![0u8; self.pair.public().modulus_len()];
        self.pair.sign(&RSA_PKCS1_SHA256, &SystemRandom::new(), input.as_bytes(), &mut signature).unwrap();
        format!("{input}.{}", b64(&signature))
    }
}

#[derive(Default)]
struct MockState {
    discovery: Option<Value>,
    jwks_queue: VecDeque<Value>,
    jwks: Value,
    jwks_calls: usize,
    nonce: String,
    authorize_url: String,
    callback_page: String,
    token_replies: VecDeque<(u16, Value)>,
    omit_refresh_token: bool,
    token_delay_ms: u64,
    refresh_count: usize,
    revoke_statuses: VecDeque<u16>,
    requests: Vec<(String, Form)>,
    registration_at_exchange: Option<Option<String>>,
}

/// The stand-in for auth.openai.com.
struct Mock {
    issuer: String,
    state: Arc<Mutex<MockState>>,
    signer: Arc<Signer>,
    store: Arc<MemoryStore>,
}

impl Mock {
    async fn start() -> Mock {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let issuer = format!("http://{}", listener.local_addr().unwrap());
        let signer = Arc::new(Signer::new());
        let state = Arc::new(Mutex::new(MockState { jwks: signer.jwks("k1"), ..Default::default() }));
        let mock = Mock { issuer, state, signer, store: Arc::new(MemoryStore::default()) };
        let shared = (mock.issuer.clone(), mock.state.clone(), mock.signer.clone(), mock.store.clone());
        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else { return };
                let s = shared.clone();
                tokio::spawn(async move { serve(stream, s.0, s.1, s.2, s.3).await });
            }
        });
        mock
    }

    fn session(&self) -> Arc<Session> {
        Arc::new(Session::for_tests(self.issuer.clone(), self.store.clone()))
    }

    fn requests_to(&self, path: &str) -> Vec<Form> {
        self.state.lock().unwrap().requests.iter().filter(|(p, _)| p == path).map(|(_, f)| f.clone()).collect()
    }

    fn id_token(&self, extra: Value) -> String {
        let mut claims = json!({ "iss": self.issuer, "aud": "oaiapp_7", "sub": "user-1", "email": "pessoa@exemplo.org", "name": "Pessoa", "exp": now_secs() + 600, "iat": now_secs() });
        for (k, v) in extra.as_object().unwrap() {
            claims[k] = v.clone();
        }
        self.signer.sign(&claims, "k1")
    }

    fn registration(&self) -> Option<Registration> {
        read_secret(&*self.store, None, REGISTRATION_ENTRY).unwrap().map(|t| serde_json::from_str(&t).unwrap())
    }

    fn tokens(&self) -> Option<TokenSet> {
        read_secret(&*self.store, None, TOKENS_ENTRY).unwrap().map(|t| serde_json::from_str(&t).unwrap())
    }

    /// A connected account whose access token has expired.
    fn save_expired_sign_in(&self) {
        let registration = json!({ "client_id": "oaiapp_7", "subject": "user-1", "email": "pessoa@exemplo.org", "name": null });
        write_secret(&*self.store, None, REGISTRATION_ENTRY, &registration.to_string()).unwrap();
        let tokens = json!({ "id_token": null, "access_token": "AT0", "refresh_token": "RT0", "token_type": "Bearer", "expires_at": now_ms() - 1000, "scopes": ["openid", "offline_access"], "saved_at": now_ms() - 3_600_000 });
        write_secret(&*self.store, None, TOKENS_ENTRY, &tokens.to_string()).unwrap();
    }

    /// A browser that, once opened at the authorize URL, comes back to the
    /// callback with the query `query` builds from the authorize parameters.
    fn browser(&self, query: impl FnOnce(&Form) -> String + Send + 'static) -> impl FnOnce(&str) -> Result<(), String> {
        let state = self.state.clone();
        move |url: &str| {
            let params = query_of(url);
            {
                let mut s = state.lock().unwrap();
                s.nonce = params.get("nonce").cloned().unwrap_or_default();
                s.authorize_url = url.to_string();
            }
            let target = format!("{}?{}", params["redirect_uri"], query(&params));
            tokio::spawn(async move {
                let page = http_get(&target).await;
                state.lock().unwrap().callback_page = page;
            });
            Ok(())
        }
    }

    /// A browser that comes back with a valid code for the issued client.
    fn good_browser(&self) -> impl FnOnce(&str) -> Result<(), String> {
        self.browser(|p| format!("code=abc&state={}&client_id=oaiapp_7", p["state"]))
    }
}

fn query_of(url: &str) -> Form {
    reqwest::Url::parse(url).unwrap().query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect()
}

fn parse_form(body: &str) -> Form {
    if body.is_empty() {
        return Form::new();
    }
    query_of(&format!("http://x/?{body}"))
}

async fn http_get(url: &str) -> String {
    let url = reqwest::Url::parse(url).unwrap();
    let mut stream = TcpStream::connect((url.host_str().unwrap(), url.port().unwrap())).await.unwrap();
    let target = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_string(),
    };
    stream.write_all(format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
    let mut reply = String::new();
    let _ = stream.read_to_string(&mut reply).await;
    reply
}

async fn serve(mut stream: TcpStream, issuer: String, state: Arc<Mutex<MockState>>, signer: Arc<Signer>, store: Arc<MemoryStore>) {
    let mut data = Vec::new();
    let mut buf = [0u8; 4096];
    let head_end = loop {
        let n = stream.read(&mut buf).await.unwrap_or(0);
        if n == 0 {
            return;
        }
        data.extend_from_slice(&buf[..n]);
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
    };
    let head = String::from_utf8_lossy(&data[..head_end]).to_string();
    let length: usize = head
        .lines()
        .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap_or(0)))
        .unwrap_or(0);
    while data.len() < head_end + length {
        let n = stream.read(&mut buf).await.unwrap_or(0);
        if n == 0 {
            break;
        }
        data.extend_from_slice(&buf[..n]);
    }
    let body = String::from_utf8_lossy(&data[head_end..]).to_string();
    let mut first = head.lines().next().unwrap_or("").split(' ');
    let method = first.next().unwrap_or("").to_string();
    let path = first.next().unwrap_or("").to_string();
    let form = parse_form(&body);
    state.lock().unwrap().requests.push((path.clone(), form.clone()));

    let (status, reply) = match (method.as_str(), path.as_str()) {
        ("GET", "/.well-known/openid-configuration") => {
            let doc = state.lock().unwrap().discovery.clone().unwrap_or_else(|| {
                json!({ "issuer": issuer, "authorization_endpoint": format!("{issuer}/authorize"), "token_endpoint": format!("{issuer}/token"), "jwks_uri": format!("{issuer}/jwks.json"), "revocation_endpoint": format!("{issuer}/revoke") })
            });
            (200, doc.to_string())
        }
        ("GET", "/jwks.json") => {
            let mut s = state.lock().unwrap();
            s.jwks_calls += 1;
            let keys = s.jwks_queue.pop_front().unwrap_or_else(|| s.jwks.clone());
            (200, keys.to_string())
        }
        ("POST", "/token") => {
            let delay = state.lock().unwrap().token_delay_ms;
            if delay > 0 {
                tokio::time::sleep(Duration::from_millis(delay)).await;
            }
            let grant = form.get("grant_type").cloned().unwrap_or_default();
            if grant == "authorization_code" {
                let registration = read_secret(&*store, None, REGISTRATION_ENTRY).unwrap();
                state.lock().unwrap().registration_at_exchange = Some(registration);
            }
            let queued = state.lock().unwrap().token_replies.pop_front();
            match queued {
                Some((status, body)) => (status, body.to_string()),
                None => {
                    let mut s = state.lock().unwrap();
                    let mut claims = json!({ "iss": issuer, "aud": "oaiapp_7", "sub": "user-1", "email": "pessoa@exemplo.org", "name": "Pessoa", "exp": now_secs() + 3600, "iat": now_secs() });
                    if grant == "authorization_code" {
                        claims["nonce"] = json!(s.nonce);
                    } else {
                        s.refresh_count += 1;
                    }
                    let n = s.refresh_count;
                    let mut reply = json!({ "access_token": format!("AT{n}"), "id_token": signer.sign(&claims, "k1"), "token_type": "Bearer", "expires_in": 3600, "scope": "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct" });
                    if !(grant == "refresh_token" && s.omit_refresh_token) {
                        reply["refresh_token"] = json!(format!("RT{n}"));
                    }
                    (200, reply.to_string())
                }
            }
        }
        ("POST", "/revoke") => (state.lock().unwrap().revoke_statuses.pop_front().unwrap_or(200), String::new()),
        _ => (404, String::new()),
    };
    let response = format!("HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

fn pending(client_id: Option<&str>) -> PendingAuth {
    PendingAuth {
        state: "st".into(),
        nonce: "no".into(),
        verifier: "v".into(),
        redirect_uri: callback_redirect_uri(51234),
        client_id: client_id.map(str::to_string),
        created_at: Instant::now(),
    }
}

const AUTHORIZE: &str = "https://auth.openai.com/api/accounts/authorize";

#[test]
fn authorize_url_registers_with_dynamic_client_and_name_hint() {
    let p = query_of(&build_authorize_url(AUTHORIZE, &pending(None), "ch", "urn:uuid:x", None));
    assert_eq!(p["client_id"], "dynamic_agent_client");
    assert_eq!(p["agent_name_hint"], "labiia_quali");
    assert_eq!(p["redirect_uri"], "http://127.0.0.1:51234/callback");
    assert_eq!(p["scope"], "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct");
    assert_eq!(p["resource"], "https://api.openai.com/v1");
    assert_eq!(p["response_type"], "code");
    assert_eq!(p["code_challenge_method"], "S256");
    assert_eq!(p["code_challenge"], "ch");
    assert_eq!(p["ext_agent_host_id"], "urn:uuid:x");
    assert_eq!(p["state"], "st");
    assert_eq!(p["nonce"], "no");
    assert!(!p.contains_key("prompt"));
    assert!(!p.contains_key("login_hint"));
}

#[test]
fn authorize_url_reuses_issued_client_without_name_hint() {
    let p = query_of(&build_authorize_url(AUTHORIZE, &pending(Some("oaiapp_123")), "ch", "h", Some("a@b.c")));
    assert_eq!(p["client_id"], "oaiapp_123");
    assert!(!p.contains_key("agent_name_hint"));
    assert_eq!(p["login_hint"], "a@b.c");
}

#[test]
fn redirect_uri_is_127_0_0_1_with_callback_path() {
    assert_eq!(callback_redirect_uri(49152), "http://127.0.0.1:49152/callback");
    assert!(!callback_redirect_uri(49152).contains("localhost"));
}

#[test]
fn pkce_challenge_is_the_unpadded_base64url_sha256_of_the_verifier() {
    let (verifier, challenge) = oauth::pkce();
    assert!(verifier.len() >= 43);
    let digest = ring::digest::digest(&ring::digest::SHA256, verifier.as_bytes());
    assert_eq!(challenge, b64(digest.as_ref()));
    assert!(!challenge.contains(['=', '+', '/']));
}

#[test]
fn callback_with_wrong_state_is_refused() {
    let base = "/callback";
    for query in ["code=c&state=x&client_id=a", "code=c&state=st&state=st&client_id=a", "code=c&client_id=a"] {
        let error = parse_callback(&format!("{base}?{query}"), &pending(None)).unwrap_err();
        assert_eq!(error.code, ErrorCode::StateMismatch, "{query}");
    }
    // Through the whole sign-in: the transaction ends, nothing is saved.
    run(async {
        let mock = Mock::start().await;
        let result = mock.session().login(mock.browser(|_| "code=abc&state=forged&client_id=oaiapp_7".into())).await;
        assert_eq!(result.unwrap_err().code, ErrorCode::StateMismatch);
        assert!(mock.tokens().is_none());
        assert!(mock.registration().is_none());
        assert!(mock.requests_to("/token").is_empty());
    });
}

#[test]
fn callback_access_denied_maps_to_access_denied() {
    let error = parse_callback("/callback?error=access_denied&state=st", &pending(None)).unwrap_err();
    assert_eq!(error.code, ErrorCode::AccessDenied);
    assert_eq!(error.message_key, "native.labiia.ai.chatgpt.access_denied");
}

#[test]
fn callback_errors_cover_missing_code_registration_and_client_changes() {
    assert_eq!(parse_callback("/callback?state=st&client_id=a", &pending(None)).unwrap_err().code, ErrorCode::InvalidResponse);
    assert_eq!(parse_callback("/callback?code=c&state=st", &pending(None)).unwrap_err().code, ErrorCode::InvalidResponse);
    assert_eq!(
        parse_callback("/callback?code=c&state=st&client_id=other", &pending(Some("oaiapp_1"))).unwrap_err().code,
        ErrorCode::AccountMismatch
    );
    assert_eq!(parse_callback("/callback?code=c&state=st&client_id=oaiapp_9", &pending(None)).unwrap(), ("c".to_string(), "oaiapp_9".to_string()));
    assert_eq!(parse_callback("/callback?code=c&state=st", &pending(Some("oaiapp_1"))).unwrap().1, "oaiapp_1");
    let mut old = pending(None);
    old.created_at = Instant::now() - Duration::from_secs(11 * 60);
    assert_eq!(parse_callback("/callback?code=c&state=st&client_id=a", &old).unwrap_err().code, ErrorCode::Expired);
    let redirect = parse_callback("/callback?error=invalid_request&error_description=bad+redirect_uri&state=st", &pending(None)).unwrap_err();
    assert_eq!(redirect.code, ErrorCode::InvalidClient);
}

#[test]
fn issued_client_id_must_not_be_dynamic_agent_client() {
    let error = parse_callback("/callback?code=c&state=st&client_id=dynamic_agent_client", &pending(None)).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidResponse);
    let error = parse_callback("/callback?code=c&state=st&client_id=bad%20id", &pending(None)).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidResponse);
}

#[test]
fn registration_is_saved_before_the_code_exchange() {
    run(async {
        let mock = Mock::start().await;
        mock.state.lock().unwrap().token_replies.push_back((500, json!({ "error": "server_error" })));
        let result = mock.session().login(mock.good_browser()).await;
        assert!(result.is_err());
        let at_exchange = mock.state.lock().unwrap().registration_at_exchange.clone().unwrap();
        assert!(at_exchange.unwrap().contains("oaiapp_7"), "the issued client is saved before the code is spent");
        assert_eq!(mock.registration().unwrap().client_id, "oaiapp_7");
        assert!(mock.tokens().is_none());
    });
}

#[test]
fn invalid_client_on_the_exchange_clears_the_registration() {
    run(async {
        let mock = Mock::start().await;
        mock.state.lock().unwrap().token_replies.push_back((401, json!({ "error": "invalid_client" })));
        let result = mock.session().login(mock.good_browser()).await;
        assert_eq!(result.unwrap_err().code, ErrorCode::InvalidClient);
        assert!(mock.registration().is_none(), "the next sign-in registers anew");
    });
}

#[test]
fn exchange_rejects_missing_id_token() {
    run(async {
        let mock = Mock::start().await;
        let http = http_client();
        let token = format!("{}/token", mock.issuer);
        mock.state.lock().unwrap().token_replies.push_back((200, json!({ "access_token": "AT", "refresh_token": "RT", "token_type": "Bearer", "expires_in": 3600, "scope": "openid offline_access" })));
        let error = exchange_code(&http, &token, "c", "oaiapp_1", "v", "http://127.0.0.1:1/callback").await.unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidResponse);

        // offline_access granted without a refresh token is refused too.
        mock.state.lock().unwrap().token_replies.push_back((200, json!({ "access_token": "AT", "id_token": "a.b.c", "token_type": "Bearer", "expires_in": 3600, "scope": "openid offline_access" })));
        let error = exchange_code(&http, &token, "c", "oaiapp_1", "v", "http://127.0.0.1:1/callback").await.unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidResponse);

        // The form: PKCE, no client secret, the resource.
        let forms = mock.requests_to("/token");
        let expected: Form = [
            ("grant_type", "authorization_code"),
            ("client_id", "oaiapp_1"),
            ("code", "c"),
            ("code_verifier", "v"),
            ("redirect_uri", "http://127.0.0.1:1/callback"),
            ("resource", "https://api.openai.com/v1"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        assert_eq!(forms[0], expected);
    });
}

#[test]
fn id_token_with_wrong_nonce_audience_issuer_or_expiry_is_refused() {
    run(async {
        let mock = Mock::start().await;
        let http = http_client();
        let cache = JwksCache::default();
        let jwks_uri = format!("{}/jwks.json", mock.issuer);
        let verify = |token: String, nonce: &'static str| {
            let (http, cache, jwks_uri, issuer) = (&http, &cache, jwks_uri.clone(), mock.issuer.clone());
            async move {
                let params = VerifyParams { client_id: "oaiapp_7", issuer: &issuer, jwks_uri: &jwks_uri, nonce: Some(nonce), now_secs: now_secs() };
                verify_id_token(http, cache, &token, &params).await
            }
        };
        let good = verify(mock.id_token(json!({ "nonce": "n1" })), "n1").await.unwrap();
        assert_eq!(good.sub, "user-1");
        assert_eq!(good.email.as_deref(), Some("pessoa@exemplo.org"));

        let refused = [
            (mock.id_token(json!({ "nonce": "n1" })), "other"),
            (mock.id_token(json!({ "nonce": "n1", "aud": "someone-else" })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "aud": ["oaiapp_7", "x"] })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "azp": "x" })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "iss": "https://auth.openai.com.evil" })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "exp": now_secs() - 60 })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "nbf": now_secs() + 60 })), "n1"),
            (mock.id_token(json!({ "nonce": "n1", "iat": now_secs() + 60 })), "n1"),
        ];
        for (i, (token, nonce)) in refused.into_iter().enumerate() {
            assert!(matches!(verify(token, nonce).await, Err(IdentityError::Invalid(_))), "case {i}");
        }
        // Within the 5 s allowance the clocks may differ.
        assert!(verify(mock.id_token(json!({ "nonce": "n1", "exp": now_secs() - 2, "iat": now_secs() + 2 })), "n1").await.is_ok());

        // A changed byte in the signed part breaks the signature.
        let token = mock.id_token(json!({ "nonce": "n1" }));
        let mut parts: Vec<String> = token.split('.').map(str::to_string).collect();
        parts[1] = b64(json!({ "iss": mock.issuer, "aud": "oaiapp_7", "sub": "intruder", "exp": now_secs() + 600, "nonce": "n1" }).to_string().as_bytes());
        assert!(matches!(verify(parts.join("."), "n1").await, Err(IdentityError::Invalid(_))));
    });
}

#[test]
fn id_token_signed_by_unknown_key_reloads_jwks_once() {
    run(async {
        let mock = Mock::start().await;
        mock.state.lock().unwrap().jwks_queue.push_back(json!({ "keys": [] }));
        let http = http_client();
        let cache = JwksCache::default();
        let jwks_uri = format!("{}/jwks.json", mock.issuer);
        let params = VerifyParams { client_id: "oaiapp_7", issuer: &mock.issuer, jwks_uri: &jwks_uri, nonce: None, now_secs: now_secs() };
        let claims = verify_id_token(&http, &cache, &mock.id_token(json!({})), &params).await.unwrap();
        assert_eq!(claims.sub, "user-1");
        assert_eq!(mock.state.lock().unwrap().jwks_calls, 2);

        // A key that is still unknown after the reload is refused, after one more fetch only.
        let stranger = mock.signer.sign(&json!({ "iss": mock.issuer, "aud": "oaiapp_7", "sub": "u", "exp": now_secs() + 600 }), "unknown");
        assert!(matches!(verify_id_token(&http, &cache, &stranger, &params).await, Err(IdentityError::Invalid(_))));
        assert_eq!(mock.state.lock().unwrap().jwks_calls, 3);

        // Keys that cannot be fetched are a passing problem, not a bad token.
        let down = format!("{}/missing-jwks", mock.issuer);
        let params = VerifyParams { jwks_uri: &down, ..params };
        assert!(matches!(verify_id_token(&http, &JwksCache::default(), &mock.id_token(json!({})), &params).await, Err(IdentityError::Unavailable)));
    });
}

#[test]
fn discovery_endpoint_outside_auth_openai_com_is_refused() {
    let doc = json!({
        "issuer": "https://auth.openai.com",
        "authorization_endpoint": "https://auth.openai.com/api/accounts/authorize",
        "token_endpoint": "https://auth.openai.com/api/accounts/oauth/token",
        "jwks_uri": "https://auth.openai.com/.well-known/jwks.json",
        "revocation_endpoint": "https://auth.openai.com/api/accounts/oauth/revoke"
    });
    let ok = check_discovery(&doc, ISSUER).unwrap();
    assert_eq!(ok.token_endpoint, "https://auth.openai.com/api/accounts/oauth/token");
    for (field, value) in [
        ("token_endpoint", "https://evil.example/token"),
        ("authorization_endpoint", "http://auth.openai.com/authorize"),
        ("jwks_uri", "https://auth.openai.com.evil.example/jwks"),
        ("revocation_endpoint", "https://auth.openai.com:8443/revoke"),
        ("issuer", "https://evil.example"),
    ] {
        let mut bad = doc.clone();
        bad[field] = json!(value);
        assert_eq!(check_discovery(&bad, ISSUER).unwrap_err().code, ErrorCode::Discovery, "{field}");
    }
    // The sign-in stops at discovery when a served document points elsewhere.
    run(async {
        let mock = Mock::start().await;
        let mut served = doc.clone();
        served["issuer"] = json!(mock.issuer);
        served["authorization_endpoint"] = json!(format!("{}/authorize", mock.issuer));
        served["jwks_uri"] = json!(format!("{}/jwks.json", mock.issuer));
        served["revocation_endpoint"] = json!(format!("{}/revoke", mock.issuer));
        mock.state.lock().unwrap().discovery = Some(served);
        let opened = Arc::new(Mutex::new(false));
        let flag = opened.clone();
        let result = mock
            .session()
            .login(move |_: &str| {
                *flag.lock().unwrap() = true;
                Ok(())
            })
            .await;
        assert_eq!(result.unwrap_err().code, ErrorCode::Discovery);
        assert!(!*opened.lock().unwrap(), "the browser is never opened");
    });
}

#[test]
fn refresh_sends_resource_and_no_scope() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        let token = mock.session().access_token().await.unwrap();
        assert_eq!(token, "AT1");
        let form = mock.requests_to("/token").pop().unwrap();
        assert_eq!(form["grant_type"], "refresh_token");
        assert_eq!(form["client_id"], "oaiapp_7");
        assert_eq!(form["refresh_token"], "RT0");
        assert_eq!(form["resource"], "https://api.openai.com/v1");
        assert!(!form.contains_key("scope"));
        let saved = mock.tokens().unwrap();
        assert_eq!(saved.access_token, "AT1");
        assert_eq!(saved.refresh_token.as_deref(), Some("RT1"));
    });
}

#[test]
fn a_token_far_from_expiry_is_used_without_refreshing() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        let session = mock.session();
        assert_eq!(session.access_token().await.unwrap(), "AT1");
        assert_eq!(session.access_token().await.unwrap(), "AT1");
        assert_eq!(mock.state.lock().unwrap().refresh_count, 1);
    });
}

#[test]
fn refresh_keeps_old_refresh_token_when_none_returned() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        mock.state.lock().unwrap().omit_refresh_token = true;
        assert_eq!(mock.session().access_token().await.unwrap(), "AT1");
        assert_eq!(mock.tokens().unwrap().refresh_token.as_deref(), Some("RT0"));
    });
}

#[test]
fn concurrent_access_token_calls_refresh_once() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        mock.state.lock().unwrap().token_delay_ms = 150;
        let session = mock.session();
        let (a, b) = (session.clone(), session.clone());
        let first = tokio::spawn(async move { a.access_token().await });
        let second = tokio::spawn(async move { b.access_token().await });
        assert_eq!(first.await.unwrap().unwrap(), "AT1");
        assert_eq!(second.await.unwrap().unwrap(), "AT1");
        assert_eq!(mock.state.lock().unwrap().refresh_count, 1);
        assert_eq!(mock.requests_to("/token").len(), 1);
    });
}

#[test]
fn relogin_code_on_refresh_clears_tokens_and_keeps_registration() {
    for code in ["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"] {
        run(async {
            let mock = Mock::start().await;
            mock.save_expired_sign_in();
            mock.state.lock().unwrap().token_replies.push_back((400, json!({ "error": code })));
            let error = mock.session().access_token().await.unwrap_err();
            assert_eq!(error.code, ErrorCode::Relogin, "{code}");
            assert!(mock.tokens().is_none(), "{code}");
            assert_eq!(mock.registration().unwrap().client_id, "oaiapp_7", "{code}");
        });
    }
}

#[test]
fn a_callback_for_another_client_clears_the_registration_so_the_next_sign_in_registers_again() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        let session = mock.session();
        let result = session.login(mock.browser(|p| format!("code=abc&state={}&client_id=oaiapp_other", p["state"]))).await;
        assert_eq!(result.unwrap_err().code, ErrorCode::AccountMismatch);
        assert_eq!(query_of(&mock.state.lock().unwrap().authorize_url)["client_id"], "oaiapp_7");
        assert!(mock.registration().is_none());

        assert!(session.login(mock.good_browser()).await.is_ok());
        let authorize = query_of(&mock.state.lock().unwrap().authorize_url);
        assert_eq!(authorize["client_id"], "dynamic_agent_client");
        assert_eq!(authorize["agent_name_hint"], "labiia_quali");
        assert_eq!(mock.registration().unwrap().client_id, "oaiapp_7");
    });
}

#[test]
fn invalid_client_on_refresh_clears_tokens_and_registration() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        mock.state.lock().unwrap().token_replies.push_back((401, json!({ "error": "invalid_client" })));
        let error = mock.session().access_token().await.unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidClient);
        assert!(mock.tokens().is_none());
        assert!(mock.registration().is_none(), "the next sign-in registers a new client");
    });
}

#[test]
fn access_token_without_a_sign_in_asks_to_connect() {
    run(async {
        let mock = Mock::start().await;
        assert_eq!(mock.session().access_token().await.unwrap_err().code, ErrorCode::NotConnected);
    });
}

#[test]
fn logout_sends_token_type_hint_and_retries_once_on_5xx() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        mock.state.lock().unwrap().revoke_statuses.push_back(502);
        mock.session().logout().await.unwrap();
        let forms = mock.requests_to("/revoke");
        assert_eq!(forms.len(), 2);
        assert_eq!(forms[1]["token"], "RT0");
        assert_eq!(forms[1]["token_type_hint"], "refresh_token");
        assert_eq!(forms[1]["client_id"], "oaiapp_7");
        assert!(mock.tokens().is_none());
    });
}

#[test]
fn logout_deletes_the_tokens_and_reports_a_failed_revocation() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        mock.state.lock().unwrap().revoke_statuses.extend([503, 503]);
        let error = mock.session().logout().await.unwrap_err();
        assert_eq!(error.code, ErrorCode::RevocationFailed);
        assert_eq!(mock.requests_to("/revoke").len(), 2, "one retry, no more");
        assert!(mock.tokens().is_none());
    });
}

#[test]
fn logout_keeps_registration() {
    run(async {
        let mock = Mock::start().await;
        mock.save_expired_sign_in();
        let session = mock.session();
        session.logout().await.unwrap();
        assert_eq!(mock.registration().unwrap().client_id, "oaiapp_7");
        assert!(session.status().is_none());
        assert_eq!(session.access_token().await.unwrap_err().code, ErrorCode::NotConnected);
    });
}

#[test]
fn listener_binds_127_0_0_1_only_and_closes_after_one_callback() {
    run(async {
        let mock = Mock::start().await;
        let session = mock.session();
        let account = session.login(mock.good_browser()).await.unwrap();
        assert_eq!(account, AccountInfo { email: "pessoa@exemplo.org".into(), name: Some("Pessoa".into()) });

        let authorize = query_of(&mock.state.lock().unwrap().authorize_url);
        assert_eq!(authorize["client_id"], "dynamic_agent_client");
        assert_eq!(authorize["ext_agent_host_id"], "urn:uuid:00000000-0000-4000-8000-000000000000");
        let redirect = reqwest::Url::parse(&authorize["redirect_uri"]).unwrap();
        assert_eq!(redirect.host_str(), Some("127.0.0.1"));
        assert_eq!(redirect.path(), "/callback");
        let port = redirect.port().unwrap();

        // The browser got the short page, and the listener is gone.
        for _ in 0..50 {
            if !mock.state.lock().unwrap().callback_page.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let page = mock.state.lock().unwrap().callback_page.clone();
        assert!(page.starts_with("HTTP/1.1 200"), "{page}");
        assert!(page.contains(&crate::i18n::t("labiia.ai.loginDone")), "{page}");
        assert!(TcpStream::connect(("127.0.0.1", port)).await.is_err());

        // Two entries: the registration and the tokens, with the fields the next sign-in needs.
        let registration = mock.registration().unwrap();
        assert_eq!((registration.client_id.as_str(), registration.subject.as_deref()), ("oaiapp_7", Some("user-1")));
        let raw: Value = serde_json::from_str(&read_secret(&*mock.store, None, TOKENS_ENTRY).unwrap().unwrap()).unwrap();
        for field in ["id_token", "access_token", "refresh_token", "token_type", "expires_at", "scopes", "saved_at"] {
            assert!(raw.get(field).is_some(), "{field}");
        }
        assert_eq!(session.status(), Some(account));

        // The next sign-in reuses the issued client, without the name hint.
        let again = session.login(mock.good_browser()).await;
        assert!(again.is_ok());
        let authorize = query_of(&mock.state.lock().unwrap().authorize_url);
        assert_eq!(authorize["client_id"], "oaiapp_7");
        assert!(!authorize.contains_key("agent_name_hint"));
        assert_eq!(authorize["login_hint"], "pessoa@exemplo.org");
    });
}

#[test]
fn a_request_to_another_path_does_not_end_the_sign_in() {
    run(async {
        let mock = Mock::start().await;
        let state = mock.state.clone();
        let session = mock.session();
        let opener = move |url: &str| {
            let params = query_of(url);
            state.lock().unwrap().nonce = params["nonce"].clone();
            let redirect = params["redirect_uri"].clone();
            let origin = redirect.trim_end_matches("/callback").to_string();
            let target = format!("{redirect}?code=abc&state={}&client_id=oaiapp_7", params["state"]);
            tokio::spawn(async move {
                let favicon = http_get(&format!("{origin}/favicon.ico")).await;
                assert!(favicon.starts_with("HTTP/1.1 404"), "{favicon}");
                http_get(&target).await;
            });
            Ok(())
        };
        assert!(session.login(opener).await.is_ok());
    });
}

#[test]
fn a_second_login_cancels_the_first() {
    run(async {
        let mock = Mock::start().await;
        let session = mock.session();
        let first_session = session.clone();
        // The first browser never comes back.
        let first = tokio::spawn(async move { first_session.login(|_: &str| Ok(())).await });
        tokio::time::sleep(Duration::from_millis(200)).await;
        let second = session.login(mock.good_browser()).await;
        assert!(second.is_ok());
        assert_eq!(first.await.unwrap().unwrap_err().code, ErrorCode::Cancelled);
    });
}

#[test]
fn an_unopenable_browser_ends_the_sign_in() {
    run(async {
        let mock = Mock::start().await;
        let result = mock.session().login(|_: &str| Err("no browser".to_string())).await;
        let error = result.unwrap_err();
        assert_eq!(error.code, ErrorCode::Browser);
        assert!(!error.message.contains("no browser"));
    });
}

#[test]
fn every_error_code_has_a_message_in_both_languages() {
    let en: Value = serde_json::from_str(include_str!("../../../../../src/renderer/locales/en.json")).unwrap();
    let pt: Value = serde_json::from_str(include_str!("../../../../../src/renderer/locales/pt-BR.json")).unwrap();
    for code in ErrorCode::ALL {
        let error = ChatGptError::new(code);
        let path: Vec<&str> = error.message_key.split('.').collect();
        for catalogue in [&en, &pt] {
            let mut node = catalogue;
            for part in &path {
                node = &node[*part];
            }
            assert!(node.is_string(), "{}", error.message_key);
        }
    }
    for key in ["loginDone", "loginFailed"] {
        assert!(en["native"]["labiia"]["ai"][key].is_string() && pt["native"]["labiia"]["ai"][key].is_string(), "{key}");
    }
}
