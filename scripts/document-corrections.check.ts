import assert from 'node:assert/strict';
import { DOCUMENT_CORRECTIONS } from '../config/document-corrections';
import { documentDate } from '../lib/identity';
import { canonicalTitle } from '../lib/titles';
import { classifyDocument } from '../lib/kinds';
import { presentBill } from '../lib/bill-presentation';
import { renderDocument } from '../lib/render';
import { hasUnverifiedMeetingDate, HOMEPAGE_MINUTES_SUBSTITUTE } from '../config/document-corrections';
import { reconcileMeetingDates } from '../lib/meeting-dates';
import { countsAsSenateRecord } from '../lib/activity';

const driveFileId = '1eNX_J_J1joa_uuhBMnhi9cwU91rC5Q1639RzSr_wUDs';
const minutes = { id: 'minutes', driveFileId, title: 'MINUTES 9 2026', content: '# Senate Meeting #9\n## October 13, 2026 / 07:00 PM / BSC 404', folderPath: '02_General Body Meetings/GBM MINUTES', sessionNumber: 114 };
assert.equal(documentDate(minutes)?.toISOString(), '2026-10-20T12:00:00.000Z');
assert.equal(canonicalTitle(minutes), DOCUMENT_CORRECTIONS[driveFileId].displayTitle);
assert.equal(documentDate({...minutes, driveFileId: 'unreviewed'})?.getUTCDate(), 13);
const bill = { id: 'bill', driveFileId: '1sK0Q2N8sjJ-WJNFAgwaZHAtxAPUzyB2x5b36m3XP7qM', title: 'Theta_TEMPLATE: Funding Bill', folderPath: '', sessionNumber: 114 };
assert.equal(classifyDocument({...bill, name: bill.title}), 'bill.funding');
assert.equal(canonicalTitle(bill), 'Take Back The Night Rally Funding Bill');
const chew = { id: 'chew', driveFileId: '1le-nVHzhSp1NDlYhiIyW2IE7KgWPCGTQ', title: '2_14 CHEW Meeting', folderPath: 'Historical Documents/2019-2020/Committees/Health, Safety, and Sustainability/Spring 2020', sessionNumber: 107, kind: 'minutes.committee' };
assert.equal(canonicalTitle(chew), 'CHEW Meeting — Minutes (02/14/20)');
assert.equal(documentDate(chew)?.toISOString(), '2020-02-14T12:00:00.000Z');
assert.equal(classifyDocument({ ...chew, name: chew.title, displayTitle: canonicalTitle(chew)! }), 'minutes.committee');
const hsa = { id: 'hsa', driveFileId: '1sxgP5wX58n_yB4zTfFM7SBjMMMdP-zQs', title: '9_13 Exec _ HSA Meeting', folderPath: 'Historical Documents/2019-2020/Executive Board/President/Meeting Minutes/VP and HSA Meetings', sessionNumber: 107, kind: 'minutes.executive' };
assert.equal(canonicalTitle(hsa), 'Executive Board × HSA Meeting — Minutes (09/13/19)');
assert.equal(documentDate(hsa)?.toISOString(), '2019-09-13T12:00:00.000Z');
assert.equal(classifyDocument({ ...hsa, name: hsa.title, displayTitle: canonicalTitle(hsa)! }), 'minutes.executive');
assert.equal(classifyDocument({...bill, driveFileId: 'blank-template', name: bill.title}), 'template');
assert.equal(presentBill(renderDocument('Senate\nStudent Government Association\nAn SGA Funding Bill\nUnfinished template', [])).header.length, 0);
// Slides whose contents list is headed AGENDA are not the committee's agenda.
const deck = { id: 'deck', driveFileId: '1uX_CF0xuhM7Wud2_lWrCPGPNcNkHtsfx', title: 'On the State of Programming.pdf', mimeType: 'application/pdf',
    content: 'On the State of\nProgramming\nSGA Internal Affairs\n11/15/2026\nGrace Guan, Chair of Programming\n\nAGENDA\nSome Context on Class Programming',
    folderPath: '05_Committees/Internal Affairs/Attachments, Presentations, Reference, etc.', sessionNumber: 114 };
assert.equal(classifyDocument({ ...deck, name: deck.title }), 'presentation');
assert.equal(canonicalTitle({ ...deck, kind: 'presentation' }), 'On the State of Programming');
assert.equal(documentDate(deck)?.toISOString(), '2026-11-15T12:00:00.000Z');
// The Consent Agenda bill is dated by its number, not its stale printed line.
const consent = { driveFileId: '1S-T07wZePJKUW-b4OfoFP3001yK8wDy1LFm2X1S7YIo', title: 'Bill - Consent Agenda Implementation',
    content: '***SGA-B.114.02.02.27-X***\n\nPresented for First Reading this **8th** day of **December** in the year **2026**', sessionNumber: 114 };
assert.equal(documentDate(consent)?.toISOString(), '2027-02-02T12:00:00.000Z');
console.log('Reviewed document correction checks passed.');

const duplicate = {...minutes, driveFileId: '1ZnG1_4EuxXb0-_CowTbrfaOUJ4wBjCxQv3nJsVZhJFs',
    title: 'MINUTES 13 2026', kind: 'minutes.senate', meetingRole: 'minutes',
    datedAt: new Date('2026-11-17T12:00:00Z'), driveCreatedTime: new Date('2026-11-18T00:10:00Z')};
assert.equal(documentDate(duplicate), null);
assert.equal(hasUnverifiedMeetingDate(duplicate.driveFileId), true);
assert.equal(canonicalTitle(duplicate), 'Senate Minutes — Duplicate Copy (Meeting Date Unverified)');
assert.equal(reconcileMeetingDates([duplicate]).size, 0);
const substitute = {...duplicate, driveFileId: HOMEPAGE_MINUTES_SUBSTITUTE,
    folderPath: "05_Committees/Internal Affairs/Demarri's Folder/Senate Minutes"};
assert.equal(countsAsSenateRecord(substitute), false);
