const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { applyConfirmedNotificationChange, updateNotificationPages } =
  loader({ '../notificationApi': new Proxy({}, { get() { throw Error('Circular API import'); } }) })('store/api/notifications/confirmedChange.ts');

test('notification cache is changed only after confirmed success, never on a rejected mutation', async () => {
  const draft = { pages: [{ notifications: [{ id: 'a', isRead: false }, { id: 'b', isRead: false }], total: 40, unreadCount: 39 }] };
  let resolve;
  const pending = applyConfirmedNotificationChange(new Promise(r => { resolve = r; }), () => updateNotificationPages(draft, { ids: ['a'], read: true }));
  assert.equal(draft.pages[0].notifications[0].isRead, false);
  resolve(); await pending;
  assert.deepEqual(draft.pages[0].notifications.map(n => n.isRead), [true, false]);
  const before = JSON.stringify(draft);
  await applyConfirmedNotificationChange(Promise.reject(Error('offline')), () => updateNotificationPages(draft, { ids: ['a'], remove: true }));
  assert.equal(JSON.stringify(draft), before);
  assert.equal(draft.pages[0].total, 40); assert.equal(draft.pages[0].unreadCount, 39);
});
test('read all, unread and removal update every loaded page without altering other rows', () => {
  const draft = { pages: [{ notifications: [{ id: 'a', isRead: false }] }, { notifications: [{ id: 'b', isRead: false }] }] };
  updateNotificationPages(draft, { read: true });
  assert.ok(draft.pages.every(p => p.notifications[0].isRead));
  updateNotificationPages(draft, { ids: ['b'], read: false });
  assert.equal(draft.pages[0].notifications[0].isRead, true);
  assert.equal(draft.pages[1].notifications[0].isRead, false);
  updateNotificationPages(draft, { ids: ['b'], remove: true });
  assert.equal(draft.pages[0].notifications.length, 1); assert.equal(draft.pages[1].notifications.length, 0);
});
