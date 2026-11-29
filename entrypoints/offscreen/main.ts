// A background worker cannot create blob: URLs, which chrome.downloads needs for
// files too large for a data: URL. This hidden page creates them instead.
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== browser.runtime.id || message?.target !== 'offscreen') return;
  const bytes = Uint8Array.from(atob(message.base64), (c) => c.charCodeAt(0));
  sendResponse(URL.createObjectURL(new Blob([bytes], { type: message.mime })));
});
