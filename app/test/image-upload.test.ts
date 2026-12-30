// What the composer sends for a picked photo (lib/image-upload.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { imageUpload } from '../src/lib/image-upload.ts'

const JPEG = '/9j/4AAQSkZJRg=='
const PNG = 'iVBORw0KGgo='

test('an iPhone photo is named and typed as the JPEG it is', () => {
  assert.deepEqual(imageUpload('IMG_0001.HEIC', 'image/heic', JPEG), { name: 'IMG_0001.jpg', type: 'image/jpeg', data: JPEG })
  assert.deepEqual(imageUpload(null, undefined, JPEG), { name: 'image.jpg', type: 'image/jpeg', data: JPEG })
})

test('another format keeps its name and type', () => {
  assert.deepEqual(imageUpload('shot.png', 'image/png', PNG), { name: 'shot.png', type: 'image/png', data: PNG })
})
