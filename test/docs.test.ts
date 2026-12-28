import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { methodology } from '../shared/methodology.ts';

/** Two documents describe the running code. These checks fail when the file map, the rule version or a link goes stale. */

const read = (path: string) => readFileSync(path, 'utf8');
const architecture = read('docs/ARCHITECTURE.md');
const documents = ['README.md', 'AGENTS.md', ...readdirSync('docs').filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? files(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]));
const source = ['api', 'server', 'shared', 'web/src', 'scripts', 'test'].flatMap(files).filter((path) => /\.(tsx?|mjs|css)$/.test(path));
const linksOf = (text: string) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
const slug = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-');
const anchors = (path: string) => new Set([...read(path).matchAll(/^#+ (.*)$/gm)].map((match) => slug(match[1])));

it('keeps two documents: the concept and the architecture', () => {
  expect(documents.slice(2).sort()).toEqual(['docs/ARCHITECTURE.md', 'docs/CONCEPT.md']);
});

describe('File map', () => {
  const map = architecture.slice(architecture.indexOf('\n## File map\n'), architecture.indexOf('\n## The rules\n'));

  it('lists every source file and test', () => {
    const listed = new Set(linksOf(map).map((url) => join('docs', url)));
    expect(source.filter((path) => !listed.has(path))).toEqual([]);
  });

  it('names a test only for a file the test reads', () => {
    const wrong = map.split('\n').filter((line) => line.startsWith('| [')).flatMap((line) => {
      const [file, , tests] = line.slice(1, -1).split(' | ').map((cell) => linksOf(cell).map((url) => join('docs', url)));
      const text = (tests ?? []).map(read).join('\n');
      return text && !file.some((path) => text.includes(path.replace(/\.tsx?$/, ''))) ? [line] : [];
    });
    expect(wrong).toEqual([]);
  });
});

it('Architecture names the version in shared/methodology.ts', () => {
  expect(architecture).toContain(`Version \`${methodology.version}\``);
});

it('links open an existing file and heading', () => {
  const missing = (target: string, anchor?: string) => !existsSync(target) || (!!anchor && target.endsWith('.md') && !anchors(target).has(anchor));
  const inDocuments = documents.flatMap((path) => linksOf(read(path)).filter((url) => !/^(https?|mailto):/.test(url)).filter((url) => {
    const [name, anchor] = url.split('#');
    return missing(name ? join(dirname(path), name) : path, anchor);
  }).map((url) => `${path}: ${url}`));
  const inCode = source.filter((path) => path !== 'test/docs.test.ts').flatMap((path) => [...read(path).matchAll(/(?<![\w/])docs\/(\w+\.md)(?:#([\w-]+))?/g)]
    .filter((match) => missing(`docs/${match[1]}`, match[2])).map((match) => `${path}: ${match[0]}`));
  expect([...inDocuments, ...inCode]).toEqual([]);
});
