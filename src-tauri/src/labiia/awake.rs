//! Keeps the computer awake while it reads a recording, which can take hours.
//!
//! When the screen goes dark on its own, a notebook slows its processor down
//! to almost nothing, or stops altogether: an interview left transcribing
//! would take several times longer, or never finish. The screen itself may
//! still go dark, and closing the lid or choosing Sleep still works. On
//! systems without a way to ask, everything goes on as before.

/// The request; it ends when this is dropped, however the work ended.
pub struct Awake(#[allow(dead_code)] Option<system::Request>);

impl Awake {
    pub fn hold(why: &str) -> Self {
        Self(system::Request::new(why))
    }
}

#[cfg(target_os = "windows")]
mod system {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Power::{PowerCreateRequest, PowerRequestExecutionRequired, PowerRequestSystemRequired, PowerSetRequest};
    use windows::Win32::System::Threading::{POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0};
    use windows::core::PWSTR;

    /// The handle, as a number so the work may move between threads.
    pub struct Request(isize);

    impl Request {
        pub fn new(why: &str) -> Option<Self> {
            let mut why: Vec<u16> = why.encode_utf16().chain([0]).collect();
            let context = REASON_CONTEXT {
                Version: 0,
                Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
                Reason: REASON_CONTEXT_0 { SimpleReasonString: PWSTR(why.as_mut_ptr()) },
            };
            // SAFETY: `context` and the text it points to outlive the call, which copies them.
            let handle = unsafe { PowerCreateRequest(&context) }.ok()?;
            let request = Self(handle.0 as isize);
            // SAFETY: the handle was just created and is closed only on drop.
            unsafe {
                PowerSetRequest(handle, PowerRequestSystemRequired).ok()?;
                let _ = PowerSetRequest(handle, PowerRequestExecutionRequired);
            }
            Some(request)
        }
    }

    impl Drop for Request {
        fn drop(&mut self) {
            // SAFETY: closing the handle, owned by this value alone, ends its requests.
            let _ = unsafe { CloseHandle(HANDLE(self.0 as *mut _)) };
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::process::{Child, Command, Stdio};

    /// The system's own tool, which also stops by itself if the program ends.
    pub struct Request(Child);

    impl Request {
        pub fn new(_why: &str) -> Option<Self> {
            Command::new("/usr/bin/caffeinate")
                .args(["-i", "-w", &std::process::id().to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .ok()
                .map(Self)
        }
    }

    impl Drop for Request {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod system {
    pub struct Request;

    impl Request {
        pub fn new(_why: &str) -> Option<Self> {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    fn the_system_accepts_the_request() {
        assert!(super::Awake::hold("labiia_quali").0.is_some());
    }
}
