import { describe, expect, it } from 'vitest';
import { notificationId, notificationTargets } from './notifications.ts';

describe('notificationTargets', () => {
  const accounts = ['dahmi', 'mansour', 'ngm'];

  it('sends one notification to a named recipient', () => {
    expect(notificationTargets({ accounts, actorId: 'dahmi', to: 'ngm' })).toEqual(['ngm']);
  });

  it('fans a recommendation for everyone out to everyone but the sender', () => {
    // كان الـWorker يُنشئ إشعارًا للمستلم المحدد فقط، فتوصية «للجميع» لا تُشعر
    // أحدًا: تظهر في سجل التوصيات ولا يعرف بها أحد
    expect(notificationTargets({ accounts, actorId: 'dahmi', to: null })).toEqual(['mansour', 'ngm']);
    expect(notificationTargets({ accounts, actorId: 'dahmi' })).toEqual(['mansour', 'ngm']);
  });

  it('never notifies the actor', () => {
    expect(notificationTargets({ accounts, actorId: 'dahmi', to: 'dahmi' })).toEqual([]);
  });

  it('rejects a named recipient outside the known account set', () => {
    expect(notificationTargets({ accounts, actorId: 'dahmi', to: 'fabricated-user' })).toEqual([]);
  });

  it('is stable and deduplicated so a retry does not notify twice', () => {
    const first = notificationTargets({ accounts: [...accounts, 'ngm'], actorId: 'dahmi' });
    const second = notificationTargets({ accounts: ['ngm', 'mansour', 'ngm'], actorId: 'dahmi' });
    expect(first).toEqual(second);
  });

  it('derives an id per recipient from the op id', () => {
    expect(notificationId('op-1', 'ngm')).toBe('op-1:ngm');
    expect(notificationId('op-1', 'ngm')).toBe(notificationId('op-1', 'ngm'));
    expect(notificationId('op-1', 'mansour')).not.toBe(notificationId('op-1', 'ngm'));
  });
});
