//! The OAuth steps of Sign in with ChatGPT: PKCE, the discovery document,
//! the authorize URL, the browser's return to the loopback listener, and
//! the token endpoint's exchange, renewal and revocation.

use super::{CALLBACK_PATH, ChatGptError, ErrorCode, PENDING_TTL, REGISTRATION_CLIENT_ID, RESOURCE, SCOPES, session::TokenSet};
use base64::Engine;
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::Value;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// Renewal errors that mean the refresh token is gone for good: only a new
/// sign-in helps.
pub const RELOGIN_CODES: [&str; 6] = [
    "invalid_grant",
    "invalid_refresh_token",
    "token_expired",
    "refresh_token_expired",
    "refresh_token_invalidated",
    "refresh_token_reused",
];

/// Largest request the listener reads from the browser.
const MAX_CALLBACK_REQUEST: usize = 16 * 1024;
/// How long the listener waits for one connection to send its request.
const CALLBACK_READ_TIMEOUT: Duration = Duration::from_secs(5);

fn error(code: ErrorCode) -> ChatGptError {
    ChatGptError::new(code)
}

pub fn base64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

pub fn random_token(byte_length: usize) -> String {
    let mut bytes = vec![0u8; byte_length];
    SystemRandom::new().fill(&mut bytes).expect("the system random source works");
    base64url(&bytes)
}

/// A PKCE verifier (64 characters) and its S256 challenge,
/// base64url(SHA-256(verifier)) without padding.
pub fn pkce() -> (String, String) {
    let verifier = random_token(48);
    let digest = ring::digest::digest(&ring::digest::SHA256, verifier.as_bytes());
    let challenge = base64url(digest.as_ref());
    (verifier, challenge)
}

/// The HTTP client for the login endpoints. It never follows a redirect, so
/// a code or a token is only ever sent to the endpoint discovery named.
pub fn http_client() -> reqwest::Client {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(concat!("labiia_quali/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("the HTTP client builds")
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Discovery {
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub jwks_uri: String,
    pub revocation_endpoint: Option<String>,
}

/// An endpoint from the discovery document, accepted only on the issuer's
/// own origin (scheme, host and port).
fn same_origin(value: Option<&Value>, issuer: &str) -> Result<String, ChatGptError> {
    let text = value.and_then(Value::as_str).ok_or_else(|| error(ErrorCode::Discovery))?;
    let url = reqwest::Url::parse(text).map_err(|_| error(ErrorCode::Discovery))?;
    if url.origin().ascii_serialization() != issuer {
        return Err(error(ErrorCode::Discovery));
    }
    Ok(url.to_string())
}

/// Checks the discovery document: its issuer is the expected one and every
/// endpoint is on that issuer, so the sign-in never talks to another host.
pub fn check_discovery(doc: &Value, issuer: &str) -> Result<Discovery, ChatGptError> {
    if doc.get("issuer").and_then(Value::as_str) != Some(issuer) {
        return Err(error(ErrorCode::Discovery));
    }
    Ok(Discovery {
        authorization_endpoint: same_origin(doc.get("authorization_endpoint"), issuer)?,
        token_endpoint: same_origin(doc.get("token_endpoint"), issuer)?,
        jwks_uri: same_origin(doc.get("jwks_uri"), issuer)?,
        revocation_endpoint: match doc.get("revocation_endpoint") {
            None | Some(Value::Null) => None,
            value => Some(same_origin(value, issuer)?),
        },
    })
}

/// One sign-in attempt. Used once: the browser's return ends it.
#[derive(Clone, Debug)]
pub struct PendingAuth {
    pub state: String,
    pub nonce: String,
    pub verifier: String,
    pub redirect_uri: String,
    /// The client id already issued for this account; absent on the first
    /// sign-in, which registers one.
    pub client_id: Option<String>,
    pub created_at: Instant,
}

/// Always 127.0.0.1, never `localhost`, which may resolve elsewhere.
pub fn callback_redirect_uri(port: u16) -> String {
    format!("http://127.0.0.1:{port}{CALLBACK_PATH}")
}

pub fn build_authorize_url(endpoint: &str, pending: &PendingAuth, challenge: &str, host_id: &str, login_hint: Option<&str>) -> String {
    let mut url = reqwest::Url::parse(endpoint).expect("discovery checked the endpoint");
    let registering = pending.client_id.is_none();
    {
        let mut query = url.query_pairs_mut();
        query
            .append_pair("client_id", pending.client_id.as_deref().unwrap_or(REGISTRATION_CLIENT_ID))
            .append_pair("ext_agent_host_id", host_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", &pending.redirect_uri)
            .append_pair("scope", &SCOPES.join(" "))
            .append_pair("resource", RESOURCE)
            .append_pair("state", &pending.state)
            .append_pair("nonce", &pending.nonce)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", challenge);
        if registering {
            query.append_pair("agent_name_hint", super::APP_NAME);
        } else if let Some(hint) = login_hint.filter(|h| !h.is_empty()) {
            query.append_pair("login_hint", hint);
        }
    }
    url.to_string()
}

/// A client id OpenAI may issue: short, plain characters, and never the
/// registration placeholder.
fn valid_issued_client_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        && id != REGISTRATION_CLIENT_ID
}

/// An OAuth error that means the client or its redirect URI is no longer
/// accepted: the saved registration has to go.
fn is_client_error(error: &str, description: &str) -> bool {
    error == "invalid_client" || error.contains("redirect_uri") || description.contains("redirect_uri")
}

/// Reads the browser's return (`/callback?...`) for `pending`. Gives the
/// authorization code and the issued client id.
pub fn parse_callback(target: &str, pending: &PendingAuth) -> Result<(String, String), ChatGptError> {
    if pending.created_at.elapsed() > PENDING_TTL {
        return Err(error(ErrorCode::Expired));
    }
    let url = reqwest::Url::parse(&format!("http://127.0.0.1{target}")).map_err(|_| error(ErrorCode::InvalidResponse))?;
    let all = |name: &str| -> Vec<String> { url.query_pairs().filter(|(k, _)| k == name).map(|(_, v)| v.into_owned()).collect() };
    let first = |name: &str| all(name).into_iter().next();

    let states = all("state");
    if states.len() != 1 || states[0] != pending.state {
        return Err(error(ErrorCode::StateMismatch));
    }
    if let Some(code) = first("error") {
        let description = first("error_description").unwrap_or_default();
        return Err(error(if code == "access_denied" {
            ErrorCode::AccessDenied
        } else if is_client_error(&code, &description) {
            ErrorCode::InvalidClient
        } else {
            ErrorCode::Refused
        }));
    }
    let codes = all("code");
    if codes.len() != 1 || codes[0].is_empty() {
        return Err(error(ErrorCode::InvalidResponse));
    }
    let returned = first("client_id").unwrap_or_default();
    let client_id = match &pending.client_id {
        Some(issued) => {
            if !returned.is_empty() && &returned != issued {
                return Err(error(ErrorCode::AccountMismatch));
            }
            issued.clone()
        }
        None => {
            if returned.is_empty() {
                return Err(error(ErrorCode::InvalidResponse));
            }
            returned
        }
    };
    if !valid_issued_client_id(&client_id) {
        return Err(error(ErrorCode::InvalidResponse));
    }
    Ok((codes[0].clone(), client_id))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn number(value: Option<&Value>) -> Option<f64> {
    match value? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// Reads a token response. Scopes absent from it are the previous ones.
fn parse_token_response(data: &Value, previous_scopes: &[String]) -> Result<TokenSet, ChatGptError> {
    let text = |name: &str| data.get(name).and_then(Value::as_str).map(str::to_string);
    let access_token = text("access_token").filter(|t| !t.is_empty()).ok_or_else(|| error(ErrorCode::InvalidResponse))?;
    let token_type = text("token_type").filter(|t| t.eq_ignore_ascii_case("bearer")).ok_or_else(|| error(ErrorCode::InvalidResponse))?;
    let expires_in = number(data.get("expires_in")).filter(|n| n.is_finite() && *n > 0.0).ok_or_else(|| error(ErrorCode::InvalidResponse))?;
    let scopes = match text("scope") {
        Some(scope) => scope.split_whitespace().map(str::to_string).collect(),
        None => previous_scopes.to_vec(),
    };
    // OpenAI may say how soon a renewal is allowed, in seconds or milliseconds.
    let earliest_refresh_at = number(data.get("earliest_refresh_at"))
        .filter(|n| n.is_finite() && *n > 0.0)
        .map(|n| if n > 1e12 { n as i64 } else { (n * 1000.0) as i64 });
    let now = now_ms();
    Ok(TokenSet {
        id_token: text("id_token"),
        access_token,
        refresh_token: text("refresh_token"),
        token_type,
        expires_at: now + (expires_in * 1000.0) as i64,
        scopes,
        saved_at: now,
        earliest_refresh_at,
    })
}

fn form_body(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(k, v)| format!("{}={}", urlencoding::encode(k), urlencoding::encode(v)))
        .collect::<Vec<_>>()
        .join("&")
}

/// The reply of a form POST: its status and JSON body (empty object when
/// there is none). `None` when the endpoint could not be reached.
async fn post_form(http: &reqwest::Client, endpoint: &str, pairs: &[(&str, &str)]) -> Option<(u16, Value)> {
    let reply = http
        .post(endpoint)
        .header("content-type", "application/x-www-form-urlencoded")
        .header("accept", "application/json")
        .body(form_body(pairs))
        .send()
        .await
        .ok()?;
    let status = reply.status().as_u16();
    let body = reply.bytes().await.ok()?;
    let data = serde_json::from_slice(&body).unwrap_or_else(|_| Value::Object(Default::default()));
    Some((status, data))
}

fn oauth_error(data: &Value) -> (String, String) {
    let field = |name: &str| data.get(name).and_then(Value::as_str).unwrap_or_default().to_string();
    (field("error"), field("error_description"))
}

/// Trades the authorization code for tokens, with PKCE and no client secret.
pub async fn exchange_code(
    http: &reqwest::Client,
    token_endpoint: &str,
    code: &str,
    client_id: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<TokenSet, ChatGptError> {
    let form = [
        ("grant_type", "authorization_code"),
        ("client_id", client_id),
        ("code", code),
        ("code_verifier", verifier),
        ("redirect_uri", redirect_uri),
        ("resource", RESOURCE),
    ];
    let (status, data) = post_form(http, token_endpoint, &form).await.ok_or_else(|| error(ErrorCode::Network))?;
    if !(200..300).contains(&status) {
        let (code, description) = oauth_error(&data);
        return Err(error(if is_client_error(&code, &description) {
            ErrorCode::InvalidClient
        } else if status >= 500 {
            ErrorCode::Network
        } else {
            ErrorCode::Refused
        }));
    }
    let tokens = parse_token_response(&data, &[])?;
    if tokens.id_token.is_none() {
        return Err(error(ErrorCode::InvalidResponse));
    }
    if tokens.scopes.iter().any(|s| s == "offline_access") && tokens.refresh_token.is_none() {
        return Err(error(ErrorCode::InvalidResponse));
    }
    Ok(tokens)
}

/// Renews the tokens. No `scope` is sent: the renewal keeps the granted
/// ones. The old refresh token stays when OpenAI does not send a new one.
pub async fn refresh_tokens(
    http: &reqwest::Client,
    token_endpoint: &str,
    client_id: &str,
    refresh_token: &str,
    previous_scopes: &[String],
) -> Result<TokenSet, ChatGptError> {
    let form = [("grant_type", "refresh_token"), ("client_id", client_id), ("refresh_token", refresh_token), ("resource", RESOURCE)];
    let (status, data) = post_form(http, token_endpoint, &form).await.ok_or_else(|| error(ErrorCode::Network))?;
    if !(200..300).contains(&status) {
        let (code, _) = oauth_error(&data);
        return Err(error(if RELOGIN_CODES.contains(&code.as_str()) {
            ErrorCode::Relogin
        } else if code == "invalid_client" {
            ErrorCode::InvalidClient
        } else if status >= 500 {
            ErrorCode::Network
        } else {
            ErrorCode::Refused
        }));
    }
    let mut tokens = parse_token_response(&data, previous_scopes)?;
    if tokens.refresh_token.is_none() {
        tokens.refresh_token = Some(refresh_token.to_string());
    }
    Ok(tokens)
}

/// Revokes the refresh token; an empty 200 is success. One more attempt
/// after a network failure or a 5xx, none after another refusal.
pub async fn revoke_refresh_token(http: &reqwest::Client, endpoint: &str, client_id: &str, refresh_token: &str, retry_wait: Duration) -> bool {
    let form = [("token", refresh_token), ("token_type_hint", "refresh_token"), ("client_id", client_id)];
    for attempt in 0..2 {
        if let Some((status, _)) = post_form(http, endpoint, &form).await {
            if (200..300).contains(&status) {
                return true;
            }
            if status < 500 {
                return false;
            }
        }
        if attempt == 0 {
            tokio::time::sleep(retry_wait).await;
        }
    }
    false
}

/// Reads one HTTP request's method and target, or `None` for anything that
/// is not a well-formed request line within the size cap.
async fn read_request_line(stream: &mut TcpStream) -> Option<(String, String)> {
    let mut data = Vec::new();
    let mut buf = [0u8; 2048];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        if data.len() >= MAX_CALLBACK_REQUEST {
            return None;
        }
        let n = stream.read(&mut buf).await.ok()?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&buf[..n]);
    }
    let text = String::from_utf8_lossy(&data);
    let mut parts = text.lines().next()?.split(' ');
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    parts.next().filter(|v| v.starts_with("HTTP/"))?;
    Some((method, target))
}

fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let reply = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(reply.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// The short page the browser shows when the sign-in ends.
pub async fn respond_page(stream: &mut TcpStream, done: bool) {
    let message = crate::i18n::t(if done { "labiia.ai.loginDone" } else { "labiia.ai.loginFailed" });
    let body = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>labiia_quali</title></head><body style=\"font-family:sans-serif;margin:3em\"><p>{}</p></body></html>",
        html_escape(&message)
    );
    respond(stream, "200 OK", &body).await;
}

/// Waits for the browser's request to the callback path and gives its
/// connection and target. Requests to other paths (a favicon, say) get a
/// 404 and the wait goes on.
pub async fn next_callback(listener: &TcpListener) -> std::io::Result<(TcpStream, String)> {
    loop {
        let (mut stream, _) = listener.accept().await?;
        let Ok(Some((method, target))) = tokio::time::timeout(CALLBACK_READ_TIMEOUT, read_request_line(&mut stream)).await else {
            continue;
        };
        let path = target.split('?').next().unwrap_or_default();
        if method == "GET" && path == CALLBACK_PATH {
            return Ok((stream, target));
        }
        respond(&mut stream, "404 Not Found", "").await;
    }
}
