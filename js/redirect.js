msalRedirectBridge.broadcastResponseToMainFrame().catch(function (e) { document.body.textContent = "Sign-in could not be completed: " + (e && e.message || e); });
