import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boxText } from '../src/lib/box-text.ts'

test('messages of the box are German in the German app', () => {
  assert.equal(boxText('Anthropic rejected this key. Check that you copied all of it.', 'de'), 'Anthropic hat diesen Schlüssel abgelehnt. Prüfe, ob du ihn ganz kopiert hast.')
  assert.equal(boxText('OpenAI could not check the key (error 500). Nothing was saved. Try again in a minute.', 'de'), 'OpenAI konnte den Schlüssel nicht prüfen (Fehler 500). Es wurde nichts gespeichert. Versuch es in einer Minute noch einmal.')
  assert.equal(boxText('Ace did not answer in time. Try again.', 'de'), 'Ace hat nicht rechtzeitig geantwortet. Versuch es noch einmal.')
})

test('English and unknown messages stay as they came', () => {
  assert.equal(boxText('Ace did not answer in time. Try again.', 'en'), 'Ace did not answer in time. Try again.')
  assert.equal(boxText('Something new.', 'de'), 'Something new.')
})
