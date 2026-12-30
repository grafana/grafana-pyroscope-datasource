import { type monacoTypes, type Monaco } from '@grafana/ui';

import { CompletionProvider } from './autocomplete';
import { completeMatchers } from './selector';

describe('CompletionProvider', () => {
  it.each([
    ['{env=~"backend-.*|gra┃"}', 'grafana.api', String.raw`{env=~"backend-.*|grafana\\.api"}`],
    ['{env!~"py┃|api"}', 'pyroscope', '{env!~"pyroscope|api"}'],
    ['{env=~"(api|py┃)-.*"}', 'pyroscope', '{env=~"(api|pyroscope)-.*"}'],
    ['{env=~"a|┃|b"}', 'x+y(z)', String.raw`{env=~"a|x\\+y\\(z\\)|b"}`],
    ['{env=~"[a|b]|┃"}', 'foo|bar', String.raw`{env=~"[a|b]|foo\\|bar"}`],
    [String.raw`{env=~"a\\|b┃|c"}`, 'prod', '{env=~"prod|c"}'],
    [String.raw`{env=~"a\\|b|┃"}`, 'a"b\\c', String.raw`{env=~"a\\|b|a\"b\\\\c"}`],
    ['{env="a|b┃"}', 'x+y.z', '{env="x+y.z"}'],
    ['{env != "|"}', 'prod', '{env != "prod"}'],
    ['{env =~ "|"}', 'a.b', String.raw`{env =~ "a\\.b"}`],
    ['{env!~|}', 'prod', '{env!~"prod"}'],
    ['{env = |}', 'a"b', String.raw`{env = "a\"b"}`],
    ['{env="prod/ea|st",other="ok"}', 'prod/east2', '{env="prod/east2",other="ok"}'],
    ['{env="|"}', 'a"b\\c\n', String.raw`{env="a\"b\\c\n"}`],
    ['{"k8s|"}', 'k8s.namespace', '{"k8s.namespace"}'],
    ['{"k8s.na|me"="foo"}', 'k8s.namespace', '{"k8s.namespace"="foo"}'],
    ['{env="a,}b", next="|"}', 'prod', '{env="a,}b", next="prod"}'],
  ])('replaces the complete token at %s', async (input, label, expected) => {
    const marker = input.includes('┃') ? '┃' : '|';
    const text = input.replace(marker, '');
    const { provider, model } = setup(text, input.indexOf(marker), [label], async () => [label]);
    const { suggestions } = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    const { insertText, range } = suggestions[0];
    if (!('startColumn' in range)) {
      throw new Error('Expected a single replacement range');
    }
    expect(text.slice(0, range.startColumn - 1) + insertText + text.slice(range.endColumn - 1)).toBe(expected);
  });

  it.each(['api.*┃', '[a|┃b]', 'foo(bar)┃', 'a|^prod┃$', String.raw`\\d┃+`, String.raw`\\Qfoo|┃bar\\E`])(
    'does not overwrite the regex pattern %s',
    async (pattern) => {
      const input = `{env=~"${pattern}"}`;
      const { provider, model } = setup(input.replace('┃', ''), input.indexOf('┃'), [], async () => ['prod']);
      expect(await provider.provideCompletionItems(model, {} as monacoTypes.Position)).toEqual({ suggestions: [] });
    }
  );

  it.each([
    ['{env=~"a|"}', 1],
    ['{env="a|"}', 0],
    [String.raw`{env=~"a\\|"}`, 0],
  ] as const)('only triggers on a regex alternative delimiter in %s', async (text, count) => {
    const { provider, model } = setup(text, text.indexOf('|') + 1, [], async () => ['prod']);
    expect(provider.triggerCharacters).toContain('|');
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position, {
      triggerCharacter: '|',
      triggerKind: 1,
    });
    expect(result.suggestions).toHaveLength(count);
  });

  it('preserves complete matchers, operators and escapes when scoping suggestions', () => {
    expect(
      Array.from(
        completeMatchers(
          String.raw`{env != "a,}\"b", app =~ "prod.*", host!~"test", partial=, "k8s.name"="x"}`,
          'k8s.name'
        )
      )
    ).toEqual([String.raw`env!="a,}\"b"`, 'app=~"prod.*"', 'host!~"test"']);
  });

  it('suggests labels', async () => {
    const { provider, model } = setup('{}', 1, defaultLabels);
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
      expect.objectContaining({ label: 'foo', insertText: 'foo' }),
    ]);
  });

  it('suggests quoted label values before the closing brace', async () => {
    const { provider, model } = setup('{foo=}', 5, defaultLabels);
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
      expect.objectContaining({ label: 'bar', insertText: '"bar"' }),
    ]);
  });

  it('suggests label values inside quotes', async () => {
    const { provider, model } = setup('{foo=""}', 6, defaultLabels);
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
      expect.objectContaining({ label: 'bar', insertText: 'bar' }),
    ]);
  });

  it('suggests nothing after the closing brace', async () => {
    const { provider, model } = setup('{foo=}', 6, defaultLabels);
    expect(await provider.provideCompletionItems(model, {} as monacoTypes.Position)).toEqual({ suggestions: [] });
  });

  it('suggests nothing without labels', async () => {
    const { provider, model } = setup('{foo=""}', 6, []);
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([]);
  });

  it('suggests labels on empty input', async () => {
    const { provider, model } = setup('', 0, defaultLabels);
    const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
    expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
      expect.objectContaining({ label: 'foo', insertText: '{foo="' }),
    ]);
  });

  describe('UTF-8 label names', () => {
    const utf8Labels = ['foo', 'k8s.namespace'];

    it('suggests quoted UTF-8 label on empty input', async () => {
      const { provider, model } = setup('', 0, utf8Labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'foo', insertText: '{foo="' }),
        expect.objectContaining({ label: 'k8s.namespace', insertText: '{"k8s.namespace"="' }),
      ]);
    });

    it('suggests quoted UTF-8 label name inside braces', async () => {
      const { provider, model } = setup('{}', 1, utf8Labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'foo', insertText: 'foo' }),
        expect.objectContaining({ label: 'k8s.namespace', insertText: '"k8s.namespace"' }),
      ]);
    });

    it('suggests values for quoted UTF-8 label name', async () => {
      const { provider, model } = setup('{"k8s.namespace"=}', 17, utf8Labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'prod', insertText: '"prod"' }),
      ]);
    });

    it('suggests values for quoted UTF-8 label name between quotes', async () => {
      const { provider, model } = setup('{"k8s.namespace"="}', 18, utf8Labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'prod', insertText: 'prod' }),
      ]);
    });

    it('suggests label names after existing quoted UTF-8 label pair', async () => {
      const { provider, model } = setup('{"k8s.namespace"="prod", }', 25, utf8Labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'foo', insertText: 'foo' }),
        expect.objectContaining({ label: 'k8s.namespace', insertText: '"k8s.namespace"' }),
      ]);
    });
  });

  describe('label names with special characters (escaping)', () => {
    it('escapes double quotes in label name on empty input', async () => {
      const labels = ['has"quote'];
      const { provider, model } = setup('', 0, labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'has"quote', insertText: '{"has\\"quote"="' }),
      ]);
    });

    it('escapes double quotes in label name inside braces', async () => {
      const labels = ['has"quote'];
      const { provider, model } = setup('{}', 1, labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'has"quote', insertText: '"has\\"quote"' }),
      ]);
    });

    it('escapes backslashes in label name on empty input', async () => {
      const labels = ['has\\backslash'];
      const { provider, model } = setup('', 0, labels);
      const result = await provider.provideCompletionItems(model, {} as monacoTypes.Position);
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'has\\backslash', insertText: '{"has\\\\backslash"="' }),
      ]);
    });
  });

  describe('existingLabels parsing (regression)', () => {
    it('passes correct label name to getLabelValues when another label exists', async () => {
      const requestedLabels: string[] = [];
      // First setup: cursor is after ", " so we're IN_LABEL_NAME — no getLabelValues call here,
      // but let's verify it works for IN_LABEL_VALUE with an existing pair.
      setup('{foo="bar", }', 12, ['foo', 'baz'], (label) => {
        requestedLabels.push(label);
        return Promise.resolve(['val']);
      });
      const { provider: p2, model: m2 } = setup('{foo="bar",baz=}', 15, ['foo', 'baz'], (label) => {
        requestedLabels.push(label);
        return Promise.resolve(['qux']);
      });
      const result = await p2.provideCompletionItems(m2, {} as monacoTypes.Position);
      expect(requestedLabels).toContain('baz');
      expect((result! as monacoTypes.languages.CompletionList).suggestions).toEqual([
        expect.objectContaining({ label: 'qux', insertText: '"qux"' }),
      ]);
    });
  });
});

const defaultLabels = ['foo'];

function setup(
  value: string,
  offset: number,
  labels: string[] = [],
  getLabelValues?: (label: string) => Promise<string[]>
) {
  const provider = new CompletionProvider();
  provider.init(
    labels,
    getLabelValues ??
      ((label) => {
        if (labels.length === 0) {
          return Promise.resolve([]);
        }
        const valMap: Record<string, string> = { foo: 'bar', 'k8s.namespace': 'prod' };
        const val = valMap[label];
        const result = [];
        if (val) {
          result.push(val);
        }
        return Promise.resolve(result);
      })
  );
  const model = makeModel(value, offset);
  provider.monaco = {
    Range: {
      fromPositions(start: monacoTypes.Position, end: monacoTypes.Position) {
        return { startColumn: start.column, endColumn: end.column };
      },
    },
    languages: {
      CompletionItemKind: {
        Enum: 1,
        EnumMember: 2,
      },
    },
  } as unknown as Monaco;
  provider.editor = {
    getModel() {
      return model;
    },
  } as monacoTypes.editor.IStandaloneCodeEditor;

  return { provider, model };
}

function makeModel(value: string, offset: number) {
  return {
    id: 'test_monaco',
    getPositionAt(index: number) {
      return { lineNumber: 1, column: index + 1 };
    },
    getOffsetAt() {
      return offset;
    },
    getValue() {
      return value;
    },
  } as unknown as monacoTypes.editor.ITextModel;
}
