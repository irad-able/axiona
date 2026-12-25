import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type FormField, kindOf, mailtoHref, matchOption, problemWith, sortFields, toCells } from '../src/form-model.ts'

const field = (label: string, dataType: string, extra: Partial<FormField> = {}): FormField => ({ dataType, id: label, isMultiple: false, isRequired: true, label, name: label, options: [], position: 0, ...extra })
const all = [
  field('Company / Organization', 'STRING', { isRequired: false }), field('I agree to be contacted about my request', 'BOOLEAN'),
  field('Email', 'STRING'), field('Full name', 'STRING'), field('Phone', 'STRING', { isRequired: false }),
  field('Project details', 'TEXT'), field('Service interest', 'ENUM'),
]

test('fields get the right control and a sensible order', () => {
  assert.deepEqual(sortFields(all).map((f) => `${f.label}:${kindOf(f)}`), ['Full name:text', 'Email:email', 'Phone:tel', 'Company / Organization:text', 'Service interest:select', 'Project details:textarea', 'I agree to be contacted about my request:checkbox'])
  assert.equal(kindOf(field('CV', 'FILE')), null)
  assert.equal(kindOf(field('Project Brief', 'TEXT')), 'textarea')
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
test('the email fallback carries the answers in a mailto link', () => {
  assert.equal(
    mailtoHref('contact@axiona-hub.com', [['Full name', 'A B'], ['Email', ' '], ['Project details', 'Event & catering']]),
    'mailto:contact@axiona-hub.com?subject=AXIONA%20project%20request&body=Full%20name%3A%20A%20B%0AProject%20details%3A%20Event%20%26%20catering',
  )
  assert.equal(mailtoHref('contact@axiona-hub.com', []), 'mailto:contact@axiona-hub.com?subject=AXIONA%20project%20request')
})
test('a service only preselects a clear match', () => {
  const o = (label: string) => ({ id: label, label, position: 0, value: label })
  const options = [o('Corporate Events'), o('Training & Capacity Building'), o('Other')]
  assert.equal(matchOption('Corporate Events', options)?.label, 'Corporate Events')
  assert.equal(matchOption('conference', [o('Conferences & Forums'), o('Other')])?.label, 'Conferences & Forums')
  assert.equal(matchOption('Marketing & Brand Identity', options), null)
})
