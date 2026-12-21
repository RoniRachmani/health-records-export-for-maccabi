import { SHORT_NAME } from '../shared/name';
import { SITE_OPEN, type RunState } from '../shared/state';

export async function updateBadge(run: RunState | null): Promise<void> {
  let text = '';
  // Badge colours from the popup's palette (popup.css).
  let color = '#2365e6';
  let textColor = '#ffffff';
  let title = '';
  if (run) {
    switch (run.status) {
      case 'running':
      case 'saving':
        text = run.percent + '%';
        title = 'Exporting: ' + run.percent + '%' + (run.detail ? ', ' + run.detail : '');
        break;
      case 'paused_session':
      case 'paused_hidden':
        text = '!';
        color = '#8a5a0b';
        textColor = '#ffffff';
        title = 'Export paused: needs you';
        break;
      case 'done':
        text = '✓';
        color = '#0e7c5a';
        title = 'Export saved';
        break;
      case 'error':
        text = '×';
        color = '#c0243b';
        title = 'Export stopped';
        break;
    }
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor({ color: textColor });
  // An empty title restores the manifest's default_title.
  await chrome.action.setTitle({ title: title && SHORT_NAME + ': ' + title });
}

/**
 * 'ready' notifications open the saved ZIP when clicked, and carry READY_BUTTONS; 'attention' ones bring the Maccabi tab
 * to the front.
 */
type NoticeKind = 'ready' | 'attention';

export function noticeKind(notificationId: string): NoticeKind | null {
  const m = /^hrem-(ready|attention)-/.exec(notificationId);
  return m ? (m[1] as NoticeKind) : null;
}

/**
 * The finished export's next step, for whoever sees the notification rather than the popup (which has closed by then):
 * the website's section on opening it, as the popup's "Open it in an AI" opens it. On macOS, Chrome puts the buttons under
 * "Options".
 */
export const READY_BUTTONS = [{ title: 'How to open in AI', url: SITE_OPEN }];

export async function notify(kind: NoticeKind, title: string, message: string): Promise<void> {
  try {
    await chrome.notifications.create('hrem-' + kind + '-' + Date.now(), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title,
      message,
      priority: 1,
      ...(kind === 'ready' && { buttons: READY_BUTTONS.map((b) => ({ title: b.title })) }),
    });
  } catch {
    /* notifications are a convenience; the popup shows the same state */
  }
}
