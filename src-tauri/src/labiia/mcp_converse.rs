//! The connector's conversation with the AI app: one message per line in,
//! one per line out.
//!
//! Tool calls are answered side by side. `next_step` may wait most of a
//! minute for a step, and an app with subagents asks for several parts of an
//! analysis through this one connection: answered in turn, a part that waits
//! would hold back another's answer until the app gave up on it. Everything
//! else is answered in the order it came.

use serde_json::{Value, json};
use std::io::{BufRead, Write};
use std::sync::Mutex;

/// Answers each message of `input` on `output` until the app closes it and
/// the calls still open have their answers. `handle` gives the reply to a
/// message, if it has one, and may change the app's name.
pub fn converse(input: impl BufRead, output: impl Write + Send, handle: impl Fn(&Value, &mut String) -> Option<Value> + Sync) {
    let mut client = String::from("An AI app");
    let output = Mutex::new(output);
    let send = |reply: Value| {
        // Whole lines only, whichever call ends first.
        let line = format!("{reply}\n");
        let mut out = output.lock().unwrap_or_else(|e| e.into_inner());
        let _ = out.write_all(line.as_bytes()).and_then(|_| out.flush());
    };
    let (send, handle) = (&send, &handle);
    std::thread::scope(|calls| {
        for line in input.lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                send(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } }));
                continue;
            };
            if msg["method"] == "tools/call" {
                let mut client = client.clone();
                calls.spawn(move || handle(&msg, &mut client).map(send));
            } else if let Some(reply) = handle(&msg, &mut client) {
                send(reply);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    fn lines(messages: &[Value]) -> String {
        messages.iter().map(|m| format!("{m}\n")).collect()
    }

    fn replies(out: &[u8]) -> Vec<Value> {
        String::from_utf8_lossy(out).lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    #[test]
    fn a_call_that_waits_does_not_hold_back_the_next_one() {
        let (tell, told) = channel::<()>();
        let (tell, told) = (Mutex::new(tell), Mutex::new(told));
        let input = lines(&[json!({ "id": 1, "method": "tools/call" }), json!({ "id": 2, "method": "tools/call" })]);
        let mut out = Vec::new();
        converse(input.as_bytes(), &mut out, |msg, _| {
            if msg["id"] == 1 {
                // The first call only ends once the second was served.
                told.lock().unwrap().recv_timeout(Duration::from_secs(10)).expect("the second call was held back");
            } else {
                tell.lock().unwrap().send(()).unwrap();
            }
            Some(json!({ "id": msg["id"] }))
        });
        let mut ids: Vec<i64> = replies(&out).iter().map(|r| r["id"].as_i64().unwrap()).collect();
        ids.sort();
        assert_eq!(ids, [1, 2], "each call has its answer even though the app closed its side");
    }

    #[test]
    fn a_call_carries_the_name_the_app_gave_and_noise_gets_an_error() {
        let input = format!("\nnot json\n{}", lines(&[json!({ "id": 1, "method": "initialize" }), json!({ "method": "notifications/initialized" }), json!({ "id": 2, "method": "tools/call" })]));
        let mut out = Vec::new();
        converse(input.as_bytes(), &mut out, |msg, client| {
            if msg["method"] == "initialize" {
                *client = "claude-ai".into();
            }
            msg.get("id").map(|id| json!({ "id": id, "client": *client }))
        });
        let got = replies(&out);
        assert_eq!(got.len(), 3);
        assert_eq!(got[0]["error"]["code"], -32700);
        assert_eq!(got[2], json!({ "id": 2, "client": "claude-ai" }));
    }
}
