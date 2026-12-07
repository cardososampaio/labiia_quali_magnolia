//! Verifies the id_token OpenAI returns: an RS256 signature by a key of the
//! issuer's JWKS, and the claims that tie it to this sign-in.

use base64::Engine;
use ring::signature::{RSA_PKCS1_2048_8192_SHA256, RsaPublicKeyComponents};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

/// Clock difference allowed between this computer and OpenAI, in seconds.
const CLOCK_SKEW: f64 = 5.0;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claims {
    pub sub: String,
    pub email: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum IdentityError {
    /// The issuer's keys could not be fetched: a passing problem, not a bad token.
    Unavailable,
    /// The token is not valid for this sign-in. The text is for tests only.
    Invalid(&'static str),
}

#[derive(Clone, Debug, Deserialize)]
struct Jwk {
    kty: String,
    #[serde(default)]
    kid: Option<String>,
    #[serde(default)]
    n: Option<String>,
    #[serde(default)]
    e: Option<String>,
}

/// The issuers' keys, by JWKS address, for as long as the program runs.
#[derive(Default)]
pub struct JwksCache(Mutex<HashMap<String, Vec<Jwk>>>);

pub struct VerifyParams<'a> {
    /// The issued client id: the token's audience.
    pub client_id: &'a str,
    pub issuer: &'a str,
    pub jwks_uri: &'a str,
    /// The sign-in's nonce; renewals have none to check.
    pub nonce: Option<&'a str>,
    pub now_secs: i64,
}

fn decode(part: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD_INDIFFERENT.decode(part).ok()
}

fn decode_json(part: &str) -> Option<Value> {
    serde_json::from_slice(&decode(part)?).ok()
}

async fn load_jwks(http: &reqwest::Client, cache: &JwksCache, uri: &str, force: bool) -> Result<Vec<Jwk>, IdentityError> {
    if !force && let Some(keys) = cache.0.lock().unwrap().get(uri) {
        return Ok(keys.clone());
    }
    let reply = http.get(uri).header("accept", "application/json").send().await.map_err(|_| IdentityError::Unavailable)?;
    if !reply.status().is_success() {
        return Err(IdentityError::Unavailable);
    }
    let body = reply.bytes().await.map_err(|_| IdentityError::Unavailable)?;
    let data: Value = serde_json::from_slice(&body).map_err(|_| IdentityError::Unavailable)?;
    let keys: Vec<Jwk> = data
        .get("keys")
        .and_then(Value::as_array)
        .map(|keys| keys.iter().filter_map(|k| serde_json::from_value(k.clone()).ok()).collect())
        .unwrap_or_default();
    cache.0.lock().unwrap().insert(uri.to_string(), keys.clone());
    Ok(keys)
}

fn find_key<'a>(keys: &'a [Jwk], kid: Option<&str>) -> Option<&'a Jwk> {
    keys.iter().find(|k| k.kty == "RSA" && k.kid.as_deref() == kid)
}

fn signature_is_valid(jwk: &Jwk, signed: &[u8], signature: &[u8]) -> bool {
    let (Some(n), Some(e)) = (jwk.n.as_deref().and_then(decode), jwk.e.as_deref().and_then(decode)) else {
        return false;
    };
    RsaPublicKeyComponents { n, e }.verify(&RSA_PKCS1_2048_8192_SHA256, signed, signature).is_ok()
}

/// The claims checks: issuer, audience (and `azp` when present or when
/// there are several audiences), expiry, not-before, issued-at (each with
/// the clock allowance), nonce and subject.
pub fn check_claims(claims: &Value, params: &VerifyParams<'_>) -> Result<Claims, IdentityError> {
    if claims.get("iss").and_then(Value::as_str) != Some(params.issuer) {
        return Err(IdentityError::Invalid("issuer"));
    }
    let audiences: Vec<&str> = match claims.get("aud") {
        Some(Value::String(one)) => vec![one.as_str()],
        Some(Value::Array(many)) => many.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    if !audiences.contains(&params.client_id) {
        return Err(IdentityError::Invalid("audience"));
    }
    let azp = claims.get("azp");
    if azp.is_some_and(|v| v.as_str() != Some(params.client_id)) {
        return Err(IdentityError::Invalid("azp"));
    }
    if audiences.len() > 1 && azp.and_then(Value::as_str) != Some(params.client_id) {
        return Err(IdentityError::Invalid("azp missing"));
    }
    let now = params.now_secs as f64;
    let time = |name: &str| claims.get(name).and_then(Value::as_f64);
    match time("exp") {
        Some(exp) if exp + CLOCK_SKEW >= now => {}
        _ => return Err(IdentityError::Invalid("expired")),
    }
    if time("nbf").is_some_and(|nbf| nbf - CLOCK_SKEW > now) {
        return Err(IdentityError::Invalid("not yet valid"));
    }
    if time("iat").is_some_and(|iat| iat - CLOCK_SKEW > now) {
        return Err(IdentityError::Invalid("issued in the future"));
    }
    if let Some(nonce) = params.nonce
        && claims.get("nonce").and_then(Value::as_str) != Some(nonce)
    {
        return Err(IdentityError::Invalid("nonce"));
    }
    let sub = claims.get("sub").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or(IdentityError::Invalid("subject"))?;
    let text = |name: &str| claims.get(name).and_then(Value::as_str).map(str::to_string);
    Ok(Claims { sub: sub.to_string(), email: text("email"), name: text("name") })
}

/// Verifies an id_token. The key is found by `kid`; when the cached keys
/// lack it, the JWKS is fetched once more (OpenAI rotates its keys).
pub async fn verify_id_token(http: &reqwest::Client, cache: &JwksCache, token: &str, params: &VerifyParams<'_>) -> Result<Claims, IdentityError> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return Err(IdentityError::Invalid("malformed"));
    }
    let header = decode_json(parts[0]).ok_or(IdentityError::Invalid("malformed"))?;
    let claims = decode_json(parts[1]).ok_or(IdentityError::Invalid("malformed"))?;
    let signature = decode(parts[2]).ok_or(IdentityError::Invalid("malformed"))?;
    if header.get("alg").and_then(Value::as_str) != Some("RS256") {
        return Err(IdentityError::Invalid("algorithm"));
    }
    let kid = header.get("kid").and_then(Value::as_str);

    let mut keys = load_jwks(http, cache, params.jwks_uri, false).await?;
    if find_key(&keys, kid).is_none() {
        keys = load_jwks(http, cache, params.jwks_uri, true).await?;
    }
    let jwk = find_key(&keys, kid).ok_or(IdentityError::Invalid("unknown key"))?;
    let signed = format!("{}.{}", parts[0], parts[1]);
    if !signature_is_valid(jwk, signed.as_bytes(), &signature) {
        return Err(IdentityError::Invalid("signature"));
    }
    check_claims(&claims, params)
}
