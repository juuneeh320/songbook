// Set the second value to the published script address (ends in /exec) before going live.
export const SCRIPT_URL = ["localhost", "127.0.0.1"].includes(location.hostname) ? "/fake" : "";
