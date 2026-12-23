import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inSafariTab} from '../src/ipad/install.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15';
const nav = (userAgent, standalone, maxTouchPoints = 5) => ({userAgent, standalone, maxTouchPoints});

test('the Home Screen tip is for a Safari tab on iPhone or iPad only', () => {
  assert.equal(inSafariTab(nav(IPHONE, false)), true);
  assert.equal(inSafariTab(nav(MAC, false)), true); // an iPad says it is a Mac
  assert.equal(inSafariTab(nav(IPHONE, true)), false); // the installed app
  assert.equal(inSafariTab(nav(MAC, undefined, 0)), false); // a real Mac
  assert.equal(inSafariTab(nav(IPHONE.replace('Version/26.2', 'CriOS/143.0'), false)), false); // Chrome
  assert.equal(inSafariTab(nav(IPHONE.replace(/ Version.*/, ' Mobile/15E148'), false)), false); // inside another app
  assert.equal(inSafariTab(nav('Mozilla/5.0 (Linux; Android 16) Chrome/143 Mobile Safari/537.36', undefined)), false);
});
