// PULSE Chrome app — opens a chromeless window, like a native application.
const APP_URL = chrome.runtime.getURL('app.html');

chrome.action.onClicked.addListener(() => {
  chrome.windows.create({
    url: APP_URL,
    type: 'popup',
    width: 460,
    height: 840,
    focused: true
  });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.action.setBadgeText({ text: 'AI' });
  chrome.action.setBadgeBackgroundColor({ color: '#d9b26a' });
});
