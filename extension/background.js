chrome.commands.onCommand.addListener((command) => {
  if (command !== 'tag-video') return;
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (tab) chrome.tabs.sendMessage(tab.id, { action: 'openTagger' }).catch(() => {});
  });
});
