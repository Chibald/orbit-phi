// Lets Claude Haiku write the facts from the source texts. Only used when the Worker has an API key.
import Anthropic from '@anthropic-ai/sdk';
import { instructions, OUTPUT_SCHEMA } from './prompt.js';

export const MODEL = 'claude-haiku-5-5';

export async function writeFacts(apiKey, subject, client = new Anthropic({ apiKey })) {
  const sources = subject.texts.map((each) => `<source url="${each.url}">\n${each.text}\n</source>`).join('\n');
  const about = subject.title ? `the song "${subject.title}" by ${subject.artist}` : `the artist ${subject.artist}`;
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: instructions(subject.lang),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
    messages: [{ role: 'user', content: `${sources}\n\nWrite the bio and facts about ${about}.` }]
  });
  if (response.stop_reason !== 'end_turn') throw new Error(`no usable answer (${response.stop_reason})`);
  return JSON.parse(response.content.find((block) => block.type === 'text').text);
}
