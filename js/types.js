// The kinds of entry the timeline knows about. To add one, add an entry here
// and matching `[data-type="…"]` colour rules in styles.css. The form, lanes,
// legend and relations all follow from this list.
//
//   endOptional  the end date may be left empty: the entry is then a single
//                point in time, drawn as a dot rather than a bar
//   rowHeight    height of one row in its lane, in px
//   fields       labels for the start and end fields
//   began/ended  verbs for describing it relative to something else
//   into         "3 years …" for something that took place during it
//
// Whether a given entry is a point or a span is decided by the entry itself:
// see isPoint() in items.js.

const SPAN = { endOptional: false, began: 'began', ended: 'ended', into: 'in' };

export const TYPES = {
  epoch: {
    ...SPAN, label: 'Epoch', plural: 'Epochs', rowHeight: 38, fields: ['Start', 'End'],
    hint: 'A long period, like the Renaissance.',
  },
  event: {
    ...SPAN, label: 'Event', plural: 'Events', rowHeight: 30, endOptional: true,
    fields: ['Date', 'End (optional)'],
    hint: 'Something that happened, like a battle or a war. Leave the end empty for a single date.',
  },
  person: {
    ...SPAN, label: 'Person', plural: 'People', rowHeight: 30,
    fields: ['Born', 'Died'], began: 'born', ended: 'died', into: 'into their life',
    hint: 'Someone, from birth to death. If they are alive, enter “present” as the death date.',
  },
};

// The order types are offered in the form; the first is the default.
export const FORM_ORDER = ['event', 'person', 'epoch'];

// What lanes can be arranged by. Apart from `type`, each is an optional
// free-text property of an item.
export const GROUPINGS = {
  type: { label: 'Type' },
  region: { label: 'Region', none: 'No region' },
  theme: { label: 'Theme', none: 'No theme' },
};
