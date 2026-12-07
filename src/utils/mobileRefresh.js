export const MOBILE_REFRESH_EVENT = "cactus-cafe:mobile-refresh";

export const registerMobileRefreshHandler = (handler) => {
  const listener = (event) => {
    if (!Array.isArray(event.detail?.tasks)) return;
    event.detail.tasks.push(Promise.resolve().then(handler));
  };

  window.addEventListener(MOBILE_REFRESH_EVENT, listener);
  return () => window.removeEventListener(MOBILE_REFRESH_EVENT, listener);
};

export const refreshMobileData = async () => {
  const tasks = [];
  window.dispatchEvent(
    new CustomEvent(MOBILE_REFRESH_EVENT, { detail: { tasks } }),
  );
  const results = await Promise.allSettled(tasks);
  const failedTask = results.find((result) => result.status === "rejected");
  if (failedTask) throw failedTask.reason;
};
