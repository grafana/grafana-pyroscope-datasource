import { escapeRegExp } from 'lodash';

import { type monacoTypes, type Monaco } from '@grafana/ui';

import { formatLabelName } from '../utils';

import { completionContext } from './selector';

export class CompletionProvider implements monacoTypes.languages.CompletionItemProvider {
  triggerCharacters = ['{', ',', '[', '(', '=', '~', ' ', '"', '|'];

  monaco: Monaco | undefined;
  editor: monacoTypes.editor.IStandaloneCodeEditor | undefined;

  private labels: string[] = [];
  private getLabelValues: (label: string) => Promise<string[]> = () => Promise.resolve([]);

  init(labels: string[], getLabelValues: (label: string) => Promise<string[]>) {
    this.labels = labels;
    this.getLabelValues = getLabelValues;
  }

  async provideCompletionItems(
    model: monacoTypes.editor.ITextModel,
    position: monacoTypes.Position,
    trigger?: monacoTypes.languages.CompletionContext
  ): Promise<monacoTypes.languages.CompletionList> {
    if (!(this.monaco && this.editor)) {
      throw new Error('provideCompletionItems called before CompletionProvider was initialized');
    }
    if (this.editor.getModel()?.id !== model.id) {
      return { suggestions: [] };
    }

    const text = model.getValue();
    const offset = model.getOffsetAt(position);
    const context = completionContext(text, offset);
    if (!context || (trigger?.triggerCharacter === '|' && (!context.regex || context.start !== offset))) {
      return { suggestions: [] };
    }

    // Monaco's word boundaries split values such as paths and quoted label names.
    const range = this.monaco.Range.fromPositions(model.getPositionAt(context.start), model.getPositionAt(context.end));
    const kinds = this.monaco.languages.CompletionItemKind;
    const items = context.label === undefined ? this.labels : await this.getLabelValues(context.label);
    if (!items?.length) {
      return { suggestions: [] };
    }
    const suggestions = items.map((label, index) => {
      // A suggested value is literal, even when the matcher is a regular expression.
      const literal = context.regex ? escapeRegExp(label) : label;
      let insertText: string;
      if (context.quoted) {
        insertText = JSON.stringify(literal).slice(1, -1);
      } else if (context.label !== undefined) {
        insertText = JSON.stringify(literal);
      } else {
        const name = formatLabelName(label);
        insertText = text ? name : `{${name}="`;
      }
      return {
        kind: context.label === undefined ? kinds.Enum : kinds.EnumMember,
        label,
        insertText,
        sortText: index.toString().padStart(items.length.toString().length, '0'),
        range,
      };
    });
    return { suggestions };
  }
}
