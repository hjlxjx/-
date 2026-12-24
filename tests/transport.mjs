import {unpackFrame} from './native.mjs'
import core from '../web/core.js'
import assert from 'node:assert/strict'
for(const [w,h] of [[256,256],[513,321],[5472,3648]]){
 const data=Buffer.alloc(48+w*h)
 data.writeInt32LE(w,0);data.writeInt32LE(h,4)
 for(let i=48;i<data.length;i++)if(i%256<17)data[i]=i&255
 data[data.length-1]=123
 const packed=Buffer.from(core.packSparseFrame(data))
 assert(packed.length<data.length)
 assert.deepEqual(unpackFrame(packed),data)
 assert.throws(()=>unpackFrame(packed.subarray(0,-1)))
 data.fill(255,48)
 assert.equal(core.packSparseFrame(data),data)
}
console.log('PASS sparse transport, odd stride, dense fallback, truncated input')
