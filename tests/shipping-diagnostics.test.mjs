import test from 'node:test';
import assert from 'node:assert/strict';
import {safeApiErrors} from '../netlify/functions/live-shipping.mjs';
test('retains actual validation reason and pointer',()=>assert.deepEqual(safeApiErrors({errors:[{status:'400',title:'Invalid State',source:{pointer:'/data/recipient/state'},detail:'State is required'}]}),[{status:'400',title:'Invalid State',pointer:'/data/recipient/state',detail:'State is required'}]));
test('redacts recipient and credentials',()=>{const x=JSON.stringify(safeApiErrors({errors:[{detail:'Invalid CARR 103 KM 6.2 Int. 7873941757 test@example.com Bearer secret-token'}]},{address:'CARR 103 KM 6.2 Int.',phone_number:'7873941757'}));for(const v of ['CARR','7873941757','test@example.com','secret-token'])assert.ok(!x.includes(v));});
test('handles absent errors',()=>assert.deepEqual(safeApiErrors(null),[]));
