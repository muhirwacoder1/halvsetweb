import { test } from 'node:test';
import assert from 'node:assert/strict';
import { internationalPhone, validateNewPassword } from '../src/authValidation.ts';
import { validateMedia } from '../src/mediaPolicy.ts';

test('Rwanda local numbers and explicit international numbers normalize consistently', () => {
  assert.equal(internationalPhone('+250','0788 123 456'), '+250788123456');
  assert.equal(internationalPhone('+250','+254 712 345 678'), '+254712345678');
  assert.throws(() => internationalPhone('250','0788123456'));
  assert.throws(() => internationalPhone('+250','hello'));
});
test('new passwords follow the configured minimum and confirmation requirements', () => {
  assert.throws(() => validateNewPassword('short'));
  assert.throws(() => validateNewPassword('a sufficiently long phrase','different long phrase'));
  assert.doesNotThrow(() => validateNewPassword('a sufficiently long phrase','a sufficiently long phrase'));
});
test('active content cannot be uploaded as an avatar or voice clip', () => {
  for (const type of ['text/html','image/svg+xml','application/javascript']) {
    assert.throws(() => validateMedia('avatar',type,100));
    assert.throws(() => validateMedia('voice',type,100));
  }
});
test('invalid sizes, oversized files and mismatched media categories are rejected', () => {
  for (const size of [0,-1,NaN,Infinity,2.5,5*1024*1024+1]) assert.throws(() => validateMedia('avatar','image/png',size));
  assert.throws(() => validateMedia('avatar','audio/webm',100));
  assert.throws(() => validateMedia('voice','audio/webm',10*1024*1024+1));
});
test('valid file types normalize parameters without increasing permitted size', () => {
  assert.deepEqual(validateMedia('voice','audio/webm;codecs=opus',300), { contentType:'audio/webm', size:300 });
  assert.deepEqual(validateMedia('avatar','IMAGE/JPEG',5*1024*1024), { contentType:'image/jpeg',size:5*1024*1024 });
});
