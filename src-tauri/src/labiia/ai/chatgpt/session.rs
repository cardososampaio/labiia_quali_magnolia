//! The ChatGPT sign-in as a whole: signing in, keeping a valid access
//! token, signing out, and the two vault entries behind them.

use super::identity::{Claims, IdentityError, JwksCache, VerifyParams, verify_id_token};
use super::oauth::{self, Discovery, PendingAuth};
use super::{AccountInfo, ChatGptError, DISCOVERY_PATH, DISCOVERY_TTL, ErrorCode, ISSUER, PENDING_TTL, REFRESH_MARGIN_MS, REGISTRATION_ENTRY, TOKENS_ENTRY};
use crate::labiia::ai::vault::{self, Store};
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::pin::pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

/// The `chatgpt:registration` entry: the issued client and its account.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Registration {
    pub client_id: String,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

/// The `chatgpt:tokens` entry. Times are milliseconds since 1970.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TokenSet {
    pub id_token: Option<String>,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub token_type: String,
    pub expires_at: i64,
    pub scopes: Vec<String>,
    pub saved_at: i64,
    /// Before this time OpenAI does not want a renewal; the current token is
    /// used while it still works.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub earliest_refresh_at: Option<i64>,
}

fn error(code: ErrorCode) -> ChatGptError {
    ChatGptError::new(code)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn identity_error(e: IdentityError) -> ChatGptError {
    match e {
        IdentityError::Unavailable => error(ErrorCode::Network),
        IdentityError::Invalid(_) => error(ErrorCode::Identity),
    }
}

enum Either<A, B> {
    Left(A),
    Right(B),
}

/// Whichever of two futures finishes first; the other is dropped.
async fn race<A: Future, B: Future>(a: A, b: B) -> Either<A::Output, B::Output> {
    let mut a = pin!(a);
    let mut b = pin!(b);
    std::future::poll_fn(|cx| {
        if let Poll::Ready(v) = a.as_mut().poll(cx) {
            return Poll::Ready(Either::Left(v));
        }
        if let Poll::Ready(v) = b.as_mut().poll(cx) {
            return Poll::Ready(Either::Right(v));
        }
        Poll::Pending
    })
    .await
}

pub struct Session {
    /// The expected issuer; every endpoint must be on it.
    issuer: String,
    discovery_url: String,
    store: Arc<dyn Store>,
    /// A test data folder gives the vault entries their own names.
    test_dir: Option<PathBuf>,
    host_id: Box<dyn Fn() -> String + Send + Sync>,
    http: reqwest::Client,
    discovery: Mutex<Option<(Instant, Discovery)>>,
    jwks: JwksCache,
    /// One renewal at a time: the refresh token changes on every use, so a
    /// second renewal with the old one would fail and end the sign-in.
    refresh_lock: tokio::sync::Mutex<()>,
    /// The sign-in waiting for the browser, which a newer one cancels.
    pending: Mutex<Option<(u64, oneshot::Sender<()>)>>,
    next_login: AtomicU64,
    revoke_retry_wait: Duration,
}

impl Session {
    fn new(issuer: String, store: Arc<dyn Store>, test_dir: Option<PathBuf>, host_id: Box<dyn Fn() -> String + Send + Sync>) -> Self {
        Session {
            discovery_url: format!("{issuer}{DISCOVERY_PATH}"),
            issuer,
            store,
            test_dir,
            host_id,
            http: oauth::http_client(),
            discovery: Mutex::new(None),
            jwks: JwksCache::default(),
            refresh_lock: tokio::sync::Mutex::new(()),
            pending: Mutex::new(None),
            next_login: AtomicU64::new(0),
            revoke_retry_wait: Duration::from_millis(800),
        }
    }

    /// The real one: auth.openai.com and the system vault.
    pub fn production() -> Self {
        Session::new(
            ISSUER.to_string(),
            Arc::new(vault::SystemStore),
            crate::labiia::data_dir_override(),
            Box::new(|| crate::labiia::ai::settings::load(crate::storage::user_data_dir()).host_id),
        )
    }

    #[cfg(test)]
    pub fn for_tests(issuer: String, store: Arc<dyn Store>) -> Self {
        let mut session = Session::new(issuer, store, None, Box::new(|| "00000000-0000-4000-8000-000000000000".to_string()));
        session.revoke_retry_wait = Duration::from_millis(10);
        session
    }

    /// This computer's id as OpenAI wants it, `urn:uuid:<v4>`.
    fn host_id(&self) -> String {
        let id = (self.host_id)();
        if id.starts_with("urn:uuid:") { id } else { format!("urn:uuid:{id}") }
    }

    fn read<T: for<'de> Deserialize<'de>>(&self, name: &str) -> Result<Option<T>, ChatGptError> {
        match vault::read_secret(&*self.store, self.test_dir.as_deref(), name).map_err(|_| error(ErrorCode::Vault))? {
            None => Ok(None),
            // An unreadable entry counts as none: the researcher signs in again.
            Some(text) => Ok(serde_json::from_str(&text).ok()),
        }
    }

    fn write<T: Serialize>(&self, name: &str, value: &T) -> Result<(), ChatGptError> {
        let text = serde_json::to_string(value).map_err(|_| error(ErrorCode::Vault))?;
        vault::write_secret(&*self.store, self.test_dir.as_deref(), name, &text).map_err(|_| error(ErrorCode::Vault))
    }

    fn remove(&self, name: &str) -> Result<(), ChatGptError> {
        vault::remove_secret(&*self.store, self.test_dir.as_deref(), name).map_err(|_| error(ErrorCode::Vault))
    }

    fn registration(&self) -> Result<Option<Registration>, ChatGptError> {
        self.read(REGISTRATION_ENTRY)
    }

    fn tokens(&self) -> Result<Option<TokenSet>, ChatGptError> {
        self.read(TOKENS_ENTRY)
    }

    /// The connected account: there are tokens and a registration with its
    /// e-mail. Nothing is sent anywhere to find out.
    pub fn status(&self) -> Option<AccountInfo> {
        let tokens = self.tokens().ok().flatten()?;
        if tokens.access_token.is_empty() {
            return None;
        }
        let registration = self.registration().ok().flatten()?;
        Some(AccountInfo { email: registration.email.unwrap_or_default(), name: registration.name })
    }

    /// The discovery document, read again after an hour.
    async fn discovery(&self) -> Result<Discovery, ChatGptError> {
        if let Some((at, doc)) = self.discovery.lock().unwrap().as_ref()
            && at.elapsed() < DISCOVERY_TTL
        {
            return Ok(doc.clone());
        }
        let reply = self
            .http
            .get(&self.discovery_url)
            .header("accept", "application/json")
            .send()
            .await
            .map_err(|_| error(ErrorCode::Network))?;
        if !reply.status().is_success() {
            return Err(error(ErrorCode::Network));
        }
        let body = reply.bytes().await.map_err(|_| error(ErrorCode::Network))?;
        let doc = serde_json::from_slice(&body).map_err(|_| error(ErrorCode::Discovery))?;
        let discovery = oauth::check_discovery(&doc, &self.issuer)?;
        *self.discovery.lock().unwrap() = Some((Instant::now(), discovery.clone()));
        Ok(discovery)
    }

    async fn verify(&self, discovery: &Discovery, token: &str, client_id: &str, nonce: Option<&str>) -> Result<Claims, IdentityError> {
        let params = VerifyParams { client_id, issuer: &self.issuer, jwks_uri: &discovery.jwks_uri, nonce, now_secs: now_ms() / 1000 };
        verify_id_token(&self.http, &self.jwks, token, &params).await
    }

    /// Signs in. `open` opens the browser at the authorize URL. A second
    /// sign-in while this one waits cancels this one.
    pub async fn login(&self, open: impl FnOnce(&str) -> Result<(), String>) -> Result<AccountInfo, ChatGptError> {
        let id = self.next_login.fetch_add(1, Ordering::SeqCst);
        let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
        if let Some((_, previous)) = self.pending.lock().unwrap().replace((id, cancel_tx)) {
            let _ = previous.send(());
        }
        let result = match race(self.login_flow(open), cancel_rx).await {
            Either::Left(result) => result,
            Either::Right(_) => Err(error(ErrorCode::Cancelled)),
        };
        let mut pending = self.pending.lock().unwrap();
        if pending.as_ref().is_some_and(|(current, _)| *current == id) {
            *pending = None;
        }
        result
    }

    async fn login_flow(&self, open: impl FnOnce(&str) -> Result<(), String>) -> Result<AccountInfo, ChatGptError> {
        let discovery = self.discovery().await?;
        let registration = self.registration()?;
        let (verifier, challenge) = oauth::pkce();
        // The listener is open before the browser is, so the browser's
        // return always finds it; it listens on 127.0.0.1 only.
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.map_err(|_| error(ErrorCode::Network))?;
        let port = listener.local_addr().map_err(|_| error(ErrorCode::Network))?.port();
        let pending = PendingAuth {
            state: oauth::random_token(32),
            nonce: oauth::random_token(32),
            verifier,
            redirect_uri: oauth::callback_redirect_uri(port),
            client_id: registration.as_ref().map(|r| r.client_id.clone()),
            created_at: Instant::now(),
        };
        let login_hint = registration.as_ref().and_then(|r| r.email.as_deref());
        let url = oauth::build_authorize_url(&discovery.authorization_endpoint, &pending, &challenge, &self.host_id(), login_hint);
        open(&url).map_err(|_| error(ErrorCode::Browser))?;

        let (mut stream, target) = match tokio::time::timeout(PENDING_TTL, oauth::next_callback(&listener)).await {
            Ok(Ok(callback)) => callback,
            Ok(Err(_)) => return Err(error(ErrorCode::Network)),
            Err(_) => return Err(error(ErrorCode::Expired)),
        };
        // One callback per sign-in: the listener closes before the exchange.
        drop(listener);
        let outcome = self.finish_login(&discovery, &pending, &target, registration).await;
        oauth::respond_page(&mut stream, outcome.is_ok()).await;
        outcome
    }

    async fn finish_login(
        &self,
        discovery: &Discovery,
        pending: &PendingAuth,
        target: &str,
        previous: Option<Registration>,
    ) -> Result<AccountInfo, ChatGptError> {
        let (code, client_id) = oauth::parse_callback(target, pending).inspect_err(|e| {
            self.forget_bad_client(e);
            // OpenAI came back with another client than the saved one: the
            // saved client belongs to another account, so it goes and the
            // next sign-in registers anew instead of failing the same way.
            if e.code == ErrorCode::AccountMismatch {
                let _ = self.remove(REGISTRATION_ENTRY);
            }
        })?;
        // The code can be used once: the issued client id is saved before
        // the exchange, so a failed exchange never loses the registration.
        if previous.as_ref().map(|p| p.client_id.as_str()) != Some(client_id.as_str()) {
            self.write(REGISTRATION_ENTRY, &Registration { client_id: client_id.clone(), subject: None, email: None, name: None })?;
        }
        let tokens = oauth::exchange_code(&self.http, &discovery.token_endpoint, &code, &client_id, &pending.verifier, &pending.redirect_uri)
            .await
            .inspect_err(|e| self.forget_bad_client(e))?;
        let id_token = tokens.id_token.as_deref().ok_or_else(|| error(ErrorCode::InvalidResponse))?;
        let claims = self.verify(discovery, id_token, &client_id, Some(&pending.nonce)).await.map_err(identity_error)?;
        if let Some(previous) = &previous
            && previous.client_id == client_id
            && previous.subject.as_deref().is_some_and(|s| s != claims.sub)
        {
            // The saved client belongs to the other account: the next
            // sign-in registers a client for the account now in use.
            let _ = self.remove(REGISTRATION_ENTRY);
            return Err(error(ErrorCode::AccountMismatch));
        }
        let registration = Registration { client_id, subject: Some(claims.sub), email: claims.email.clone(), name: claims.name.clone() };
        self.write(REGISTRATION_ENTRY, &registration)?;
        self.write(TOKENS_ENTRY, &tokens)?;
        Ok(AccountInfo { email: claims.email.unwrap_or_default(), name: claims.name })
    }

    /// OpenAI no longer accepts the saved client or its redirect: the
    /// registration goes, and the next sign-in registers a new client.
    fn forget_bad_client(&self, e: &ChatGptError) {
        if e.code == ErrorCode::InvalidClient {
            let _ = self.remove(REGISTRATION_ENTRY);
        }
    }

    fn needs_refresh(tokens: &TokenSet, now: i64) -> bool {
        let near_expiry = now >= tokens.expires_at - REFRESH_MARGIN_MS;
        let too_early = tokens.earliest_refresh_at.is_some_and(|at| now < at);
        near_expiry && !(too_early && now < tokens.expires_at)
    }

    /// A valid access token, renewed when less than two minutes are left.
    pub async fn access_token(&self) -> Result<String, ChatGptError> {
        let tokens = self.tokens()?.ok_or_else(|| error(ErrorCode::NotConnected))?;
        if !Self::needs_refresh(&tokens, now_ms()) {
            return Ok(tokens.access_token);
        }
        let _renewing = self.refresh_lock.lock().await;
        // Another call may have renewed while this one waited.
        let tokens = self.tokens()?.ok_or_else(|| error(ErrorCode::NotConnected))?;
        if !Self::needs_refresh(&tokens, now_ms()) {
            return Ok(tokens.access_token);
        }
        Ok(self.refresh(tokens).await?.access_token)
    }

    async fn refresh(&self, current: TokenSet) -> Result<TokenSet, ChatGptError> {
        let registration = self.registration()?;
        let (Some(registration), Some(refresh_token)) = (registration, current.refresh_token.clone()) else {
            self.remove(TOKENS_ENTRY)?;
            return Err(error(ErrorCode::Relogin));
        };
        let discovery = self.discovery().await?;
        let next = match oauth::refresh_tokens(&self.http, &discovery.token_endpoint, &registration.client_id, &refresh_token, &current.scopes).await {
            Ok(next) => next,
            Err(e) => {
                match e.code {
                    // The sign-in is over; the registration stays for the next one.
                    ErrorCode::Relogin => self.remove(TOKENS_ENTRY)?,
                    ErrorCode::InvalidClient => {
                        self.remove(TOKENS_ENTRY)?;
                        self.forget_bad_client(&e);
                    }
                    _ => {}
                }
                return Err(e);
            }
        };
        // The old refresh token is spent: the new pair is saved before any
        // other check, or a failure here would lose the sign-in.
        self.write(TOKENS_ENTRY, &next)?;
        if let Some(id_token) = next.id_token.as_deref() {
            match self.verify(&discovery, id_token, &registration.client_id, None).await {
                Ok(claims) => {
                    if registration.subject.as_deref().is_some_and(|s| s != claims.sub) {
                        self.remove(TOKENS_ENTRY)?;
                        return Err(error(ErrorCode::AccountMismatch));
                    }
                }
                // Keys that cannot be fetched now do not undo a renewal.
                Err(IdentityError::Unavailable) => {}
                Err(e) => return Err(identity_error(e)),
            }
        }
        Ok(next)
    }

    /// Signs out: revokes the refresh token at OpenAI and deletes the
    /// tokens, even when the revocation fails (and then says so). The
    /// registration stays, so the next sign-in reuses the issued client.
    pub async fn logout(&self) -> Result<(), ChatGptError> {
        let _no_renewal = self.refresh_lock.lock().await;
        let tokens = self.tokens().ok().flatten();
        let registration = self.registration().ok().flatten();
        let mut revoked = true;
        if let (Some(refresh_token), Some(registration)) = (tokens.and_then(|t| t.refresh_token), registration) {
            revoked = match self.discovery().await {
                Ok(Discovery { revocation_endpoint: Some(endpoint), .. }) => {
                    oauth::revoke_refresh_token(&self.http, &endpoint, &registration.client_id, &refresh_token, self.revoke_retry_wait).await
                }
                _ => false,
            };
        }
        self.remove(TOKENS_ENTRY)?;
        if revoked { Ok(()) } else { Err(error(ErrorCode::RevocationFailed)) }
    }
}
