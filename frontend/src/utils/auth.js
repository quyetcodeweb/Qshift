export const getUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user"));
  } catch {
    return null;
  }
};

export const getRole = () => {
  return getUser()?.role;
};

function decodeTokenPayload(token) {
  const payload = token.split(".")[1];
  if (!payload) return null;
  const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  return JSON.parse(atob(padded));
}

export const isLoggedIn = () => {
  const token = localStorage.getItem("token");
  if (!token) return false;

  try {
    const payload = decodeTokenPayload(token);
    if (payload?.exp && payload.exp * 1000 <= Date.now()) {
      logout();
      return false;
    }
  } catch {
    logout();
    return false;
  }

  return true;
};

async function clearDevice() {
  localStorage.removeItem("availabilityFillRequest");
  localStorage.removeItem("qshift.agenda");
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      if (subscription) await subscription.unsubscribe();
      const messages = await registration?.getNotifications?.();
      messages?.forEach(message => message.close());
    } catch { /* Permission may already have been revoked on this device. */ }
  }
}

function endSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  const cleared = clearDevice();
  if (window.location.pathname !== "/login") {
    Promise.race([cleared, new Promise(resolve => setTimeout(resolve, 1500))])
      .then(() => window.location.replace("/login"));
  }
}

export const logout = endSession;
export const logoutExpiredSession = endSession;
