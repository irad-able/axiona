import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type FormField, kindOf, matchOption, problemWith, sortFields, toCells } from '../src/form-model.ts'

const field = (label: string, dataType: string, extra: Partial<FormField> = {}): FormField => ({ dataType, id: label, isMultiple: false, isRequired: true, label, name: label, options: [], position: 0, ...extra })
const all = [
  field('Company / Organization', 'STRING', { isRequired: false }), field('I agree to be contacted about my request', 'BOOLEAN'),
  field('Email', 'STRING'), field('Full name', 'STRING'), field('Phone', 'STRING', { isRequired: false }),
  field('Project details', 'TEXT'), field('Service interest', 'ENUM'),
]

test('fields get the right control and a sensible order', () => {
  assert.deepEqual(sortFields(all).map((f) => `${f.label}:${kindOf(f)}`), ['Full name:text', 'Email:email', 'Phone:tel', 'Company / Organization:text', 'Service interest:select', 'Project details:textarea', 'I agree to be contacted about my request:checkbox'])
  assert.equal(kindOf(field('CV', 'FILE')), null)
})
test('answers become cells and empty ones are left out', () => {
  assert.deepEqual(toCells(all, new Map<string, string | boolean>([['Email', ' a@b.co '], ['Phone', ' '], ['I agree to be contacted about my request', true]])), [
    { fieldId: 'I agree to be contacted about my request', value: 'true' }, { fieldId: 'Email', value: 'a@b.co' }])
})
test('required, consent and email checks', () => {
  assert.match(problemWith(all[3]!, '  ')!, /full name/)
  assert.match(problemWith(all[1]!, false)!, /tick/)
  assert.match(problemWith(all[2]!, 'nope')!, /valid email/)
  assert.equal(problemWith(all[4]!, ''), null)
})
test('a service only preselects a clear match', () => {
  const o = (label: string) => ({ id: label, label, position: 0, value: label })
  const options = [o('Corporate Events'), o('Training & Capacity Building'), o('Other')]
  assert.equal(matchOption('Corporate Events', options)?.label, 'Corporate Events')
  assert.equal(matchOption('Marketing & Brand Identity', options), null)
})
