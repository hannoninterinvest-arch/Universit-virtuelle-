import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validDriveLink} from '../lib/drive-links';
test('accept only individual HTTPS Google files',()=>{assert.ok(validDriveLink('https://drive.google.com/file/d/1234567890abc/view?usp=sharing'));assert.ok(validDriveLink('https://docs.google.com/presentation/d/1234567890abc/edit'));for(const v of ['https://drive.google.com.evil.test/file/d/1234567890abc/view','https://drive.google.com/drive/folders/1234567890abc','http://drive.google.com/file/d/1234567890abc/view','javascript:alert(1)','https://drive.google.com@evil.test/file/d/1234567890abc/view','https://drive.google.com/uc?id=1234567890abc'])assert.equal(validDriveLink(v),false);});
