const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('the language selector offers English and Italian', () => {
    const html = readFileSync('index.html', 'utf8');
    const selector = html.match(/<select id="languageSelect">([\s\S]*?)<\/select>/)[1];
    assert.deepEqual([...selector.matchAll(/<option[^>]*\bvalue="([^"]+)"/g)].map(match => match[1]), ['en', 'it']);
});

test('legacy language preferences fall back to English', () => {
    const { createLocale } = require('../js/localization.js');
    assert.equal(createLocale('fr').language, 'en');
    assert.equal(createLocale(null).t('Free Flight'), 'Free Flight');
    assert.equal(createLocale('it').t('Free Flight'), 'Volo libero');
});

test('Italian Python errors retain the line and command name', () => {
    const { createLocale } = require('../js/localization.js');
    const error = new Error('Line 4: move_forward() argument 1 needs an integer between 20 and 500');
    assert.equal(createLocale('en').error(error), error.message);
    assert.equal(createLocale('it').error(error), 'Riga 4: l’argomento 1 di move_forward() deve essere un intero tra 20 e 500');
});

test('Italian Academy messages interpolate the score and elapsed time', () => {
    const { createLocale } = require('../js/localization.js');
    const italian = createLocale('it');
    assert.equal(italian.t('Personal best {score}/100 · {time} s', { score: 100, time: italian.number(2.5, 1) }),
        'Record personale 100/100 · 2,5 s');
});

test('static text and accessibility labels use the selected locale', () => {
    const { createLocale } = require('../js/localization.js');
    const label = { textContent: ' Keyboard flight controls ' };
    let accessibilityLabel = 'Stop and reset Blockly program';
    const button = {
        getAttribute(attribute) {
            assert.equal(attribute, 'aria-label');
            return accessibilityLabel;
        },
        setAttribute(attribute, value) {
            assert.equal(attribute, 'aria-label');
            accessibilityLabel = value;
        },
    };
    const document = {
        documentElement: {},
        querySelectorAll(selector) {
            return selector === '[data-i18n]' ? [label] : [button];
        },
    };
    createLocale('it').apply(document);
    assert.equal(document.documentElement.lang, 'it');
    assert.equal(label.textContent, 'Comandi di volo da tastiera');
    assert.equal(accessibilityLabel, 'Ferma e ripristina il programma Blockly');
});
