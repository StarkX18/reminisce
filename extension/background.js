chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'fetch') {
    fetch(msg.url, msg.options)
      .then(async r => ({ ok: r.ok, status: r.status, body: await r.text() }))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, status: 0, body: '' }));
    return true; // keep channel open for async response
  }
  if (msg.action === 'tag-video') {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (tab) chrome.tabs.sendMessage(tab.id, { action: 'openTagger' }).catch(() => {});
    });
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'tag-video') return;
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (tab) chrome.tabs.sendMessage(tab.id, { action: 'openTagger' }).catch(() => {});
  });
});
