import { describe, expect, it } from 'vitest';
import { inviteCodeFrom } from '../src/shared/invite';

describe('inviteCodeFrom', () => {
  it('reads a typed code', () => {
    expect(inviteCodeFrom('abc123')).toBe('ABC123');
    expect(inviteCodeFrom(' AB C1-23 ')).toBe('ABC123');
  });
  it('reads a pasted invite link', () => {
    expect(inviteCodeFrom('https://mona-lisa-three.vercel.app/join/XK7Q2M')).toBe('XK7Q2M');
    expect(inviteCodeFrom('mona-lisa-three.vercel.app/join/xk7q2m?ref=text')).toBe('XK7Q2M');
  });
  it('reads the whole invite message the app shares', () => {
    const msg = 'Join Family Affairs on Mona Lisa — invite code XK7Q2M https://mona-lisa-three.vercel.app/join/XK7Q2M';
    expect(inviteCodeFrom(msg)).toBe('XK7Q2M');
    expect(inviteCodeFrom('Join Family Affairs on Mona Lisa — invite code XK7Q2M')).toBe('XK7Q2M');
  });
});
