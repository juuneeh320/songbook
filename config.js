// The published Google script. It gives out songs only with the team password or a valid access code.
export const SCRIPT_URL = ["localhost", "127.0.0.1"].includes(location.hostname) ? "/fake"
  : "https://script.google.com/macros/s/AKfycbzmvTBSMMucw4U-4KKjYFzapEv90Wy9AUWklHfE1rRf3XiAq0ZdWLVN7qyh1Fyt40s2/exec";
