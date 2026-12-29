import assert from 'node:assert/strict';
import { mediaTextHash } from '../lib/document-media';
import { pdfImageMarkers } from '../lib/pdf-image-markers';
import { renderDocument, runsText, type Block, type InlineRun } from '../lib/render';

const content = 'How safe do you feel?\n\nHow informed are you?\n\nSee the map here.\n';
const second = content.indexOf('How informed'), here = content.indexOf('here');
const recorded = { doc: { text: mediaTextHash(content), at: [[second, 1, 0], [here, 3, 1]] as [number, number, number][] } };
const markers = pdfImageMarkers('doc', content, recorded);
assert.deepEqual(markers.map(marker => marker.alt), ['[Image attachment]', '[3 image attachments]']);
assert.ok(markers.every(marker => marker.marker && marker.src === ''));
assert.deepEqual(pdfImageMarkers('doc', `${content}More.`, recorded), [], 'changed text drops its markers');
assert.deepEqual(pdfImageMarkers('other', content, recorded), []);

const runs = (blocks: Block[]): InlineRun[] => blocks.flatMap(block => 'runs' in block ? block.runs : []);
const rendered = runs(renderDocument(content, [], { images: markers }));
assert.deepEqual(rendered.filter(run => run.image).map(run => [run.image!.alt, run.image!.marker]), [['[Image attachment]', true], ['[3 image attachments]', true]]);
assert.equal(runsText(rendered), runsText(runs(renderDocument(content, []))), 'the document text is unchanged');
console.log('PDF image markers passed');
