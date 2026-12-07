//! Sign in with ChatGPT, the OpenAI flow for open-source apps that run on
//! the researcher's computer (developers.openai.com/siwc). The program
//! registers itself with the researcher's account on the first sign-in,
//! receives tokens through a one-time listener on 127.0.0.1, and keeps them
//! in the system vault in two entries:
//!
//! - `chatgpt:registration`: the client id OpenAI issued and the account it
//!   belongs to. It stays after signing out, so the next sign-in reuses the
//!   same client instead of registering again;
//! - `chatgpt:tokens`: the tokens, deleted on sign-out.
//!
//! Nothing here writes a token, a code or a response body to a log, an
//! event or an error message.

pub mod identity;
pub mod oauth;
pub mod session;

#[cfg(test)]
mod tests;

use serde::{Deserialize, Serialize};
use session::Session;
use std::sync::LazyLock;
use std::time::Duration;

/// The only issuer the program accepts: every endpoint and the id_token's
/// `iss` must be on it.
pub const ISSUER: &str = "https://auth.openai.com";
pub const DISCOVERY_PATH: &str = "/.well-known/openid-configuration";
/// The API the tokens are for.
pub const RESOURCE: &str = "https://api.openai.com/v1";
/// The client id that asks OpenAI to register a new client. An issued
/// client id is never this one.
pub const REGISTRATION_CLIENT_ID: &str = "dynamic_agent_client";
/// The name OpenAI shows on the consent page, sent on the first sign-in only.
pub const APP_NAME: &str = "labiia_quali";
/// OpenAI requires the same redirect path on every sign-in.
pub const CALLBACK_PATH: &str = "/callback";
pub const SCOPES: [&str; 6] = ["openid", "profile", "email", "offline_access", "resource.invoke", "chatgpt.tokens.use.direct"];
/// How long a sign-in waits for the browser to come back.
pub const PENDING_TTL: Duration = Duration::from_secs(10 * 60);
/// An access token this close to expiring is renewed before use.
pub const REFRESH_MARGIN_MS: i64 = 120_000;
/// How long the discovery document is reused before it is read again.
pub const DISCOVERY_TTL: Duration = Duration::from_secs(60 * 60);
pub const REGISTRATION_ENTRY: &str = "chatgpt:registration";
pub const TOKENS_ENTRY: &str = "chatgpt:tokens";

/// Why a sign-in, a renewal or a sign-out did not work. Each code has a
/// message under `native.labiia.ai.chatgpt.<code>`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The browser came back with a state this sign-in did not send.
    StateMismatch,
    /// The researcher did not authorize the program.
    AccessDenied,
    /// The browser did not come back in time.
    Expired,
    /// The saved sign-in no longer works; the researcher signs in again.
    Relogin,
    /// OpenAI no longer knows the program's client; the next sign-in registers anew.
    InvalidClient,
    Network,
    /// The login configuration OpenAI served is not the expected one.
    Discovery,
    /// OpenAI refused the authorization or the exchange for another reason.
    Refused,
    /// OpenAI answered without what the flow needs.
    InvalidResponse,
    /// The identity token could not be verified.
    Identity,
    /// The sign-in came back for another account than the saved one.
    AccountMismatch,
    NotConnected,
    /// A newer sign-in replaced this one.
    Cancelled,
    /// The browser could not be opened.
    Browser,
    /// The system vault could not be read or written.
    Vault,
    /// Signed out here, but OpenAI did not confirm the revocation.
    RevocationFailed,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::StateMismatch => "state_mismatch",
            ErrorCode::AccessDenied => "access_denied",
            ErrorCode::Expired => "expired",
            ErrorCode::Relogin => "relogin",
            ErrorCode::InvalidClient => "invalid_client",
            ErrorCode::Network => "network",
            ErrorCode::Discovery => "discovery",
            ErrorCode::Refused => "refused",
            ErrorCode::InvalidResponse => "invalid_response",
            ErrorCode::Identity => "identity",
            ErrorCode::AccountMismatch => "account_mismatch",
            ErrorCode::NotConnected => "not_connected",
            ErrorCode::Cancelled => "cancelled",
            ErrorCode::Browser => "browser",
            ErrorCode::Vault => "vault",
            ErrorCode::RevocationFailed => "revocation_failed",
        }
    }

    #[cfg(test)]
    pub const ALL: [ErrorCode; 16] = [
        ErrorCode::StateMismatch,
        ErrorCode::AccessDenied,
        ErrorCode::Expired,
        ErrorCode::Relogin,
        ErrorCode::InvalidClient,
        ErrorCode::Network,
        ErrorCode::Discovery,
        ErrorCode::Refused,
        ErrorCode::InvalidResponse,
        ErrorCode::Identity,
        ErrorCode::AccountMismatch,
        ErrorCode::NotConnected,
        ErrorCode::Cancelled,
        ErrorCode::Browser,
        ErrorCode::Vault,
        ErrorCode::RevocationFailed,
    ];
}

/// An error the window can show: the code, the catalogue key and the
/// message in the current language. It never carries a server's text.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptError {
    pub code: ErrorCode,
    pub message_key: String,
    pub message: String,
}

impl ChatGptError {
    pub fn new(code: ErrorCode) -> Self {
        let key = format!("labiia.ai.chatgpt.{}", code.as_str());
        ChatGptError { code, message: crate::i18n::t(&key), message_key: format!("native.{key}") }
    }
}

impl std::fmt::Display for ChatGptError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

/// The connected account, as the window shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInfo {
    pub email: String,
    pub name: Option<String>,
}

static SESSION: LazyLock<Session> = LazyLock::new(Session::production);

/// Signs in: opens the listener, then the browser at OpenAI's consent page,
/// and waits for it to come back. A second call while one waits cancels the
/// first.
pub async fn login(app: &tauri::AppHandle) -> Result<AccountInfo, ChatGptError> {
    use tauri_plugin_opener::OpenerExt;
    let app = app.clone();
    SESSION.login(move |url: &str| app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())).await
}

/// A valid access token, renewed first when it is about to expire.
// The helper's `ai.token` call uses this; no command returns a token to
// the window.
pub async fn access_token() -> Result<String, ChatGptError> {
    SESSION.access_token().await
}

/// Signs out: revokes the refresh token and deletes the tokens. The
/// registration stays for the next sign-in.
pub async fn logout() -> Result<(), ChatGptError> {
    SESSION.logout().await
}

#[tauri::command]
pub async fn ai_chatgpt_login(app: tauri::AppHandle) -> Result<AccountInfo, ChatGptError> {
    login(&app).await
}

/// Async so the vault read runs off the main thread.
#[tauri::command]
pub async fn ai_chatgpt_status() -> Option<AccountInfo> {
    SESSION.status()
}

#[tauri::command]
pub async fn ai_chatgpt_logout() -> Result<(), ChatGptError> {
    logout().await
}
