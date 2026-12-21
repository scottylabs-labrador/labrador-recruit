# 9. An answer limit counts characters or words, chosen per question

Date: 2026-12-20

## Status

Accepted

## Context

A text question can already set a shortest and longest answer, counted in
characters, and applicants see a running count such as `120 / 1000 characters`.
Essay prompts are usually set in words, so a director who wants "250 words" has
to guess a character count, and an applicant cannot check it against the word
count in the editor they drafted in.

The limit is checked twice, in the browser as the applicant types and on the
server when they submit. Two definitions of "a word" would let the page say 250
while the server refused 251.

## Decision

**`QuestionConfig` gains an optional `lengthUnit`, `"characters"` or
`"words"`.** It says what the existing `minLength` and `maxLength` count. When
it is absent the unit is characters, so every question already published keeps
its meaning.

**One function, `answerLength` in `@recruit/common`, does all the counting.**
The applicant's counter, the browser's validation and the server's validation
all call it. Surrounding whitespace never counts. A word is a run of characters
between whitespace, so `well-known` is one word.

The setting belongs to the question, so a published version keeps it like any
other setting, and changing it means publishing a new version.

## Consequences

Directors can write a prompt the way they think about it, and the number an
applicant sees is the number the server enforces.

**Counts can differ slightly from Word or Google Docs**, which treat dashes and
symbols in their own ways. An applicant exactly on a limit may see a difference
of a word or two. The counter on the page is the one that decides.

**Languages written without spaces count as very few words.** A question that
expects one should use characters.

**A word limit does not cap the size of an answer.** One very long "word" passes
it, exactly as a question with no limit passes today.

**Changing the unit does not convert the numbers.** A limit of 1000 characters
becomes 1000 words until the director edits it. Both are side by side in the
editor, and guessing a conversion would set a limit nobody chose.

### Rejected

- **Separate `minWords` and `maxWords` fields.** A question could then carry
  both kinds of limit, and the counter would have to show two totals or pick
  one.
- **Words only.** It would change the meaning of every limit already saved.
- **Cutting off typing at the limit.** Pasted text would be silently lost. The
  applicant sees how far over they are and decides what to remove.
