//! Keeps the computer awake, and at its normal speed, while it reads a
//! recording, which can take hours.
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

/// Windows may put a process without a window in efficiency mode, on the slow
/// cores of the processor; measured on a notebook, 20 seconds of recording took
/// 35 seconds in that mode and 5 outside it. The person is waiting for this
/// one, so it asks to be left out. It keeps its low priority, and gives way to what is on
/// the screen.
#[cfg(target_os = "windows")]
pub fn full_speed(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
        PROCESS_SET_INFORMATION, ProcessPowerThrottling, SetProcessInformation,
    };
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: 0,
    };
    // SAFETY: `state` outlives the call and its real size is given; the handle is closed here.
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_SET_INFORMATION, false, pid) else { return false };
        let done = SetProcessInformation(process, ProcessPowerThrottling, (&raw const state).cast(), size_of_val(&state) as u32);
        let _ = CloseHandle(process);
        done.is_ok()
    }
}

#[cfg(not(target_os = "windows"))]
pub fn full_speed(_pid: u32) -> bool {
    false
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

    #[cfg(target_os = "windows")]
    #[test]
    fn a_process_can_be_left_out_of_energy_saving() {
        assert!(super::full_speed(std::process::id()));
        assert!(!super::full_speed(0), "no such process: the reading goes on, only slower");
    }
}
