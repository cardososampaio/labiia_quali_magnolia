// A windowed program, not a command-line one: without this line Windows opens
// a terminal window next to the program. Development builds keep the terminal
// for their messages.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by an AI app (Claude Desktop…) as Magnolia's connector: talk
    // to it over stdin and stdout, not as the app (see mcp.rs).
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        magnolia_lib::mcp::run_connector();
        return;
    }
    magnolia_lib::run()
}
