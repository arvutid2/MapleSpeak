import { test, expect, type Page, type Browser } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { accounts } from '../support/database.js';
type Account = keyof typeof accounts;
function token(name: Account) {
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        sub: accounts[name],
        exp: Math.floor(Date.now() / 1000) + 3600,
        role: 'authenticated',
        aud: 'authenticated',
      }),
    ).toString('base64url'),
    'fixture-signature',
  ].join('.');
}
async function signIn(page: Page, name: Account) {
  await page.addInitScript(
    ({ access_token, id, name }) => {
      localStorage.setItem(
        'sb-127-auth-token',
        JSON.stringify({
          access_token,
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: {
            id,
            aud: 'authenticated',
            role: 'authenticated',
            email: `${name}@example.test`,
            app_metadata: { provider: 'google' },
            user_metadata: { full_name: name },
            created_at: new Date().toISOString(),
          },
        }),
      );
    },
    { access_token: token(name), id: accounts[name], name },
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add friend', exact: true })).toBeVisible();
}
async function reloadFriends(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
}
async function api(page: Page, name: Account, path: string, body?: unknown) {
  return page.request.fetch(`http://127.0.0.1:3002/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token(name)}` },
    data: body,
  });
}
async function context(browser: Browser, name: Account) {
  const ctx = await browser.newContext({
    permissions: ['microphone'],
    viewport: { width: 1440, height: 1000 },
  });
  const page = await ctx.newPage();
  await signIn(page, name);
  return { ctx, page };
}

test('guest interface, keyboard access, and three viewports', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Adventures are better together.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Guild', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your guilds' })).toBeVisible();
  await page.getByRole('button', { name: 'Party', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Party up' })).toBeVisible();
  for (const [width, height] of [
    [1440, 1000],
    [1024, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `artifacts/guest-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test('two accounts find by character, accept friendship and invite into a persistent guild', async ({
  browser,
}) => {
  const alice = await context(browser, 'alice');
  const bob = await context(browser, 'bob');
  const errors: string[] = [];
  alice.page.on('pageerror', (e) => errors.push(e.message));
  bob.page.on('pageerror', (e) => errors.push(e.message));
  await alice.page.getByRole('button', { name: 'Add friend', exact: true }).click();
  await alice.page.getByLabel('Display name or character name').fill('StarMage');
  await alice.page.getByRole('button', { name: 'Search', exact: true }).click();
  await alice.page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(alice.page.getByText('Friend request sent.', { exact: true })).toBeVisible();
  await reloadFriends(bob.page);
  await bob.page.getByRole('button', { name: /Requests/ }).click();
  await bob.page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(bob.page.getByText('You’re friends now.')).toBeVisible();
  await reloadFriends(alice.page);
  await expect(alice.page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  if (process.env.TEST_LIVEKIT === '1') {
    await alice.page.getByRole('button', { name: 'Call', exact: true }).click();
    await expect(alice.page.getByText('Calling…', { exact: true })).toBeVisible();
    await reloadFriends(bob.page);
    await bob.page.getByRole('button', { name: 'Accept call', exact: true }).click();
    await expect(bob.page.getByText('Connected', { exact: true })).toBeVisible();
    await bob.page.getByRole('button', { name: 'Leave voice', exact: true }).click();
    await alice.page.getByRole('button', { name: 'Guild', exact: true }).click();
    await expect(alice.page.getByText('Not connected', { exact: true })).toBeVisible();
  }
  await alice.page.getByRole('button', { name: 'Guild', exact: true }).click();
  await alice.page.getByRole('button', { name: 'Create guild', exact: true }).click();
  await alice.page.getByLabel('Guild name').fill('Moonleaf');
  await alice.page
    .getByRole('form', { name: 'Create guild' })
    .getByRole('button', { name: 'Create guild', exact: true })
    .click();
  await expect(
    alice.page
      .getByRole('region', { name: 'Voice groups' })
      .getByRole('heading', { name: 'Moonleaf' }),
  ).toBeVisible();
  await alice.page
    .getByRole('combobox', { name: 'Invite a friend', exact: true })
    .selectOption(accounts.bob);
  await alice.page.getByRole('button', { name: 'Invite', exact: true }).click();
  await reloadFriends(bob.page);
  await expect(bob.page.getByRole('heading', { name: 'You’re invited' })).toBeVisible();
  await bob.page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(
    bob.page
      .getByRole('region', { name: 'Voice groups' })
      .getByRole('heading', { name: 'Moonleaf', exact: true }),
  ).toBeVisible();
  await reloadFriends(bob.page);
  await bob.page.getByRole('button', { name: 'Guild', exact: true }).click();
  await expect(bob.page.getByRole('button', { name: /Moonleaf/ })).toBeVisible();
  await alice.page.getByRole('button', { name: 'Create invite link' }).click();
  const code = await alice.page.getByLabel('Invitation code').inputValue();
  expect(code).toHaveLength(20);
  await alice.page.getByText('Room options', { exact: true }).click();
  await alice.page.getByRole('button', { name: 'Revoke', exact: true }).click();
  await expect(alice.page.getByLabel('Invitation code')).toHaveCount(0);
  const cara = await context(browser, 'cara');
  await cara.page.getByLabel('Invitation link or code').fill(code);
  await cara.page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(cara.page.getByRole('alert')).toContainText('revoked');
  await alice.page.getByLabel('Manage Player 22222222', { exact: true }).click();
  await alice.page.getByRole('button', { name: 'Make moderator' }).click();
  await expect(alice.page.getByRole('button',{name:'Remove moderator role',exact:true})).toBeVisible();
  await alice.page.screenshot({ path: 'artifacts/guild-desktop.png', fullPage: true });
  const accessibility = await new AxeBuilder({ page: alice.page }).analyze();
  expect(accessibility.violations).toEqual([]);
  expect(errors).toEqual([]);
  await alice.ctx.close();
  await bob.ctx.close();
  await cara.ctx.close();
});

test('party link survives authentication entry; removed members cannot return', async ({
  browser,
}) => {
  const alice = await context(browser, 'alice');
  await alice.page.getByRole('button', { name: 'Party', exact: true }).click();
  await alice.page.getByRole('button', { name: 'Create party', exact: true }).click();
  await alice.page.getByLabel('Party name').fill('Evening quest');
  await alice.page
    .getByRole('form', { name: 'Create party' })
    .getByRole('button', { name: 'Create party', exact: true })
    .click();
  await alice.page.getByRole('button', { name: 'Create invite link' }).click();
  const code = await alice.page.getByLabel('Invitation code').inputValue();
  const drew = await context(browser, 'drew');
  await drew.page.goto(`/#invite=${code}`);
  await expect(drew.page.getByLabel('Invitation link or code')).toHaveValue(code);
  await drew.page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(
    drew.page
      .getByRole('region', { name: 'Voice groups' })
      .getByRole('heading', { name: 'Evening quest', exact: true }),
  ).toBeVisible();
  await reloadFriends(alice.page);
  await alice.page.getByRole('button', { name: 'Party', exact: true }).click();
  await alice.page.getByRole('button', { name: /Evening quest/ }).click();
  await alice.page.getByLabel('Manage Player 44444444', { exact: true }).click();
  alice.page.once('dialog', (dialog) => dialog.accept());
  await alice.page.getByRole('button', { name: 'Remove member' }).click();
  await expect(alice.page.getByText('Member removed.', { exact: true })).toBeVisible();
  await reloadFriends(drew.page);
  await drew.page.getByLabel('Invitation link or code').fill(code);
  await drew.page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(drew.page.getByRole('alert')).toContainText('removed');
  await alice.ctx.close();
  await drew.ctx.close();
});

test('real local LiveKit transports audio and respects mute, deafen and removal', async ({
  browser,
}) => {
  test.skip(process.env.TEST_LIVEKIT !== '1', 'Requires local LiveKit fixture server.');
  const a = await context(browser, 'alice');
  const b = await context(browser, 'bob');
  const created = await (
    await api(a.page, 'alice', '/commands', {
      type: 'room.create',
      kind: 'party',
      name: 'Audio verification',
    })
  ).json();
  const invitation = await (
    await api(a.page, 'alice', '/commands', { type: 'room.invite', roomId: created.roomId })
  ).json();
  await api(b.page, 'bob', '/commands', { type: 'room.join', code: invitation.code });
  for (const page of [a.page, b.page]) {
    await page.reload();
    await page.getByRole('button', { name: 'Party', exact: true }).click();
    await page.getByRole('button', { name: /Audio verification/ }).click();
    await page.getByRole('button', { name: 'Join voice', exact: true }).click();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Unmute mic', exact: true })).toBeEnabled();
  }
  await expect(a.page.locator('.voice-people .person-row')).toHaveCount(2);
  await expect(b.page.locator('.voice-people .person-row')).toHaveCount(2);
  await a.page.getByRole('button', { name: 'Unmute mic', exact: true }).click();
  await expect(a.page.getByRole('img', { name: 'Your microphone is on' })).toBeVisible();
  await a.page.screenshot({ path: '.impeccable/review/live-unmuted.png', fullPage: true });
  await expect
    .poll(() => b.page.evaluate(() => document.querySelectorAll('audio[data-voice-audio]').length))
    .toBe(1);
  await expect
    .poll(() =>
      b.page.evaluate(() => {
        const audio = document.querySelector<HTMLAudioElement>('audio[data-voice-audio]');
        return (
          !!audio &&
          !audio.paused &&
          audio.readyState >= 2 &&
          audio.currentTime > 0 &&
          audio.volume > 0
        );
      }),
    )
    .toBe(true);
  const sound = await b.page.evaluate(async () => {
    const element = document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')!;
    const audio = new AudioContext();
    await audio.resume();
    const source = audio.createMediaStreamSource(element.srcObject as MediaStream);
    const analyser = audio.createAnalyser();
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      analyser.getFloatTimeDomainData(samples);
      peak = Math.max(peak, ...samples.map(Math.abs));
      if (peak > 0.001) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    source.disconnect();
    await audio.close();
    return peak;
  });
  expect(sound).toBeGreaterThan(0.001);
  await b.page.getByRole('button', { name: 'Deafen', exact: true }).click();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBe(0);
  await b.page.getByRole('button', { name: 'Undeafen', exact: true }).click();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBeGreaterThan(0);
  await b.page.getByRole('button', { name: 'Unmute mic', exact: true }).click();
  await expect
    .poll(() => a.page.evaluate(() => document.querySelectorAll('audio[data-voice-audio]').length))
    .toBe(1);
  await b.page.getByLabel('Audio for Player 11111111', { exact: true }).click();
  await b.page.getByRole('button', { name: 'Mute locally', exact: true }).click();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBe(0);
  await b.page.getByRole('button', { name: 'Unmute locally', exact: true }).click();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBeGreaterThan(0);
  b.page.once('dialog',(dialog)=>dialog.accept());
  await b.page.getByRole('button', { name: 'Block account', exact: true }).click();
  await expect(b.page.getByText('Account blocked.', { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBe(0);
  await b.page.getByRole('button', { name: 'Leave voice', exact: true }).click();
  await b.page.getByRole('button', { name: 'Join voice', exact: true }).click();
  await expect(b.page.getByText('Connected', { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      b.page.evaluate(
        () => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume,
      ),
    )
    .toBe(0);
  await a.page.getByRole('button', { name: 'Mute mic', exact: true }).click();
  await expect(a.page.getByRole('img', { name: 'Your microphone is muted' })).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Unmute mic', exact: true })).toBeVisible();
  await api(a.page, 'alice', '/commands', {
    type: 'member.update',
    roomId: created.roomId,
    target: accounts.bob,
    action: 'remove',
  });
  await expect(b.page.getByText('Not connected', { exact: true })).toBeVisible({ timeout: 15000 });
  await a.page.screenshot({ path: 'artifacts/livekit-call.png', fullPage: true });
  await a.ctx.close();
  await b.ctx.close();
});
