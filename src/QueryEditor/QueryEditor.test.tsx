import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CoreApp, PluginType } from '@grafana/data';
import { selectors } from '@grafana/e2e-selectors';

import { PyroscopeDataSource } from '../datasource';
import { mockFetchPyroscopeDatasourceSettings } from '../mocks';
import { type ProfileTypeMessage, type Query } from '../types';

import { LabelsEditor } from './LabelsEditor';
import { type Props, QueryEditor } from './QueryEditor';

jest.mock('./LabelsEditor', () => ({
  LabelsEditor: jest.fn(jest.requireActual('./LabelsEditor').LabelsEditor),
}));

// Neither selector input carries an `id`, which is what keeps them in step with every
// other field in the editor, so there is no label to query them by.
const TRACE_ID_PLACEHOLDER = '7c9e66797425440de944be07fc1f90ae';
const SPAN_ID_PLACEHOLDER = '64f170a95f537095';

describe('createSelector (UTF-8 label names)', () => {
  beforeEach(() => {
    mockFetchPyroscopeDatasourceSettings();
  });

  it('should include UTF-8 label name in the selector sent to getLabelNames', async () => {
    const ds = setupDs();
    render(
      <QueryEditor
        query={{
          queryType: 'both',
          labelSelector: '{"k8s.namespace"="prod"}',
          profileTypeId: 'process_cpu:cpu',
          refId: 'A',
          maxNodes: 1000,
          groupBy: [],
          includeExemplars: false,
          includeHeatmap: false,
          heatmapType: 'individual',
        }}
        datasource={ds}
        onChange={jest.fn()}
        onRunQuery={() => {}}
        app={CoreApp.Explore}
      />
    );

    await waitFor(() => {
      expect(ds.getLabelNames).toHaveBeenCalledWith(
        expect.stringContaining('"k8s.namespace"="prod"'),
        expect.any(Number),
        expect.any(Number)
      );
    });
  });

  it('should include both UTF-8 and regular label names in the selector sent to getLabelNames', async () => {
    const ds = setupDs();
    render(
      <QueryEditor
        query={{
          queryType: 'both',
          labelSelector: '{"k8s.namespace"="prod",foo="bar"}',
          profileTypeId: 'process_cpu:cpu',
          refId: 'A',
          maxNodes: 1000,
          groupBy: [],
          includeExemplars: false,
          includeHeatmap: false,
          heatmapType: 'individual',
        }}
        datasource={ds}
        onChange={jest.fn()}
        onRunQuery={() => {}}
        app={CoreApp.Explore}
      />
    );

    await waitFor(() => {
      expect(ds.getLabelNames).toHaveBeenCalledWith(
        expect.stringMatching(/\"k8s\.namespace\"="prod".*foo="bar"|foo="bar".*\"k8s\.namespace\"="prod"/),
        expect.any(Number),
        expect.any(Number)
      );
    });
  });
});

describe('QueryEditor', () => {
  beforeEach(() => {
    mockFetchPyroscopeDatasourceSettings();
  });

  it('should render without error', async () => {
    setup();

    // wait for CodeEditor
    expect(await screen.findByTestId(selectors.components.CodeEditor.container)).toBeDefined();
    await waitFor(() => {
      expect(screen.getByDisplayValue('process_cpu-cpu')).toBeDefined();
    });
  });

  it('only publishes the latest selector edit across rerenders', async () => {
    const editor = jest.mocked(LabelsEditor);
    const original = editor.getMockImplementation()!;
    editor.mockImplementation(({ value, onChange }) => (
      <input aria-label="Label selector" value={value} onChange={(event) => onChange(event.target.value)} />
    ));
    jest.useFakeTimers();
    try {
      const onChange = jest.fn();
      const props: Props = {
        query: { ...baseQuery, profileIdSelector: [], spanSelector: [], traceIdSelector: [] },
        datasource: setupDs(),
        onChange,
        onRunQuery: jest.fn(),
        app: CoreApp.Explore,
      };
      const { rerender } = render(<QueryEditor {...props} />);
      const input = screen.getByRole('textbox', { name: 'Label selector' });

      fireEvent.change(input, { target: { value: '{container}' } });
      act(() => jest.advanceTimersByTime(100));
      const updatedQuery = { ...props.query, maxNodes: 2000 };
      rerender(<QueryEditor {...props} query={updatedQuery} />);
      fireEvent.change(input, { target: { value: '{conta}' } });

      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(onChange).not.toHaveBeenCalled();

      act(() => jest.advanceTimersByTime(100));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ ...updatedQuery, labelSelector: '{conta}' });
    } finally {
      jest.useRealTimers();
      editor.mockImplementation(original);
    }
  });

  it('discards pending edits when an external selector replaces the draft', async () => {
    jest.useFakeTimers();
    try {
      const props = {
        query: { ...baseQuery, profileIdSelector: [], spanSelector: [], traceIdSelector: [] },
        datasource: setupDs(),
        onChange: jest.fn(),
        onRunQuery: jest.fn(),
        app: CoreApp.Explore,
      };
      const { rerender } = render(<QueryEditor {...props} />);
      const calls = jest.mocked(LabelsEditor).mock.calls;
      calls[calls.length - 1][0].onChange('{draft}');
      rerender(<QueryEditor {...props} query={{ ...props.query, labelSelector: '{env="prod"}' }} />);
      await act(async () => {
        jest.advanceTimersByTime(250);
      });
      expect(props.onChange).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('ignores label names returned for an older selector', async () => {
    const datasource = setupDs();
    let finishFirst!: (labels: string[]) => void;
    jest.mocked(datasource.getLabelNames).mockReturnValueOnce(
      new Promise<string[]>((resolve) => {
        finishFirst = resolve;
      })
    );
    const props = { datasource, onChange: jest.fn(), onRunQuery: jest.fn(), app: CoreApp.Explore };
    const { rerender } = render(<QueryEditor {...props} query={baseQuery} />);
    rerender(<QueryEditor {...props} query={{ ...baseQuery, labelSelector: '{env="prod"}' }} />);
    const calls = jest.mocked(LabelsEditor).mock.calls;
    await waitFor(() => expect(calls[calls.length - 1][0].labels).toEqual(['label_one']));
    await act(async () => {
      finishFirst(['obsolete']);
    });
    expect(calls[calls.length - 1][0].labels).toEqual(['label_one']);
  });

  it('should render without error if empty profileTypes', async () => {
    const ds = setupDs();
    ds.getProfileTypes = jest.fn().mockResolvedValue([]);
    setup({
      props: {
        datasource: ds,
        query: {
          queryType: 'both',
          labelSelector: '',
          profileTypeId: '',
          refId: 'A',
          maxNodes: 1000,
          groupBy: [],
          includeExemplars: false,
          includeHeatmap: false,
          heatmapType: 'individual',
        },
      },
    });

    expect(await screen.findByPlaceholderText('No profile types found')).toBeDefined();
  });

  it('should render options', async () => {
    setup();
    await openOptions();
    expect(screen.getByText(/Metric/)).toBeDefined();
    expect(screen.getByText(/Profile/)).toBeDefined();
    expect(screen.getByText(/Both/)).toBeDefined();

    expect(screen.getByText(/Group by/)).toBeDefined();
  });

  it('should render correct options outside of explore', async () => {
    setup({ props: { app: CoreApp.Dashboard } });
    await openOptions();
    expect(screen.getByText(/Metric/)).toBeDefined();
    expect(screen.getByText(/Profile/)).toBeDefined();
    expect(screen.queryAllByText(/Both/).length).toBe(0);
  });

  it('should render the Trace ID and Span ID fields', async () => {
    setup();
    await openOptions();
    expect(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER)).toBeDefined();
    expect(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER)).toBeDefined();
  });

  it('should show an existing traceIdSelector value', async () => {
    setup({ props: { query: { ...baseQuery, traceIdSelector: ['7c9e66797425440de944be07fc1f90ae'] } } });
    await openOptions();
    expect(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER)).toHaveValue('7c9e66797425440de944be07fc1f90ae');
  });

  it('should show an existing spanSelector value', async () => {
    setup({ props: { query: { ...baseQuery, spanSelector: ['64f170a95f537095'] } } });
    await openOptions();
    expect(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER)).toHaveValue('64f170a95f537095');
  });

  // userEvent.paste rather than type: the Input is controlled by a `query` prop that
  // never updates here, so type() would fire one onChange per keystroke, each carrying
  // a single character.
  it('should emit traceIdSelector when a trace ID is entered', async () => {
    const { onChange } = setup();
    await openOptions();
    await userEvent.click(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER));
    await userEvent.paste('7c9e66797425440de944be07fc1f90ae');
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ traceIdSelector: ['7c9e66797425440de944be07fc1f90ae'] })
    );
  });

  it('should emit spanSelector when a span ID is entered', async () => {
    const { onChange } = setup();
    await openOptions();
    await userEvent.click(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER));
    await userEvent.paste('64f170a95f537095');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ spanSelector: ['64f170a95f537095'] }));
  });

  it('should flag a trace ID that is not 32 hex characters', async () => {
    // A span ID pasted into the Trace ID field: the mistake this check exists for.
    setup({ props: { query: { ...baseQuery, traceIdSelector: ['64f170a95f537095'] } } });
    await openOptions();
    expect(screen.getByText(/must be exactly 32 hexadecimal characters/)).toBeDefined();
  });

  it('should not flag a valid trace ID', async () => {
    setup({ props: { query: { ...baseQuery, traceIdSelector: ['7c9e66797425440de944be07fc1f90ae'] } } });
    await openOptions();
    expect(screen.queryByText(/must be exactly 32 hexadecimal characters/)).toBeNull();
  });

  it('should not flag a trace ID holding a template variable', async () => {
    // Only resolved at query time, so the editor cannot judge it.
    setup({ props: { query: { ...baseQuery, traceIdSelector: ['$traceId'] } } });
    await openOptions();
    expect(screen.queryByText(/must be exactly 32 hexadecimal characters/)).toBeNull();
  });

  it('should hide the Trace ID and Span ID fields for a metrics query', async () => {
    // The backend never forwards either selector on the metrics path, so showing the
    // fields would offer controls that do nothing.
    setup({ props: { query: { ...baseQuery, queryType: 'metrics' } } });
    await openOptions();
    expect(screen.queryByPlaceholderText(TRACE_ID_PLACEHOLDER)).toBeNull();
    expect(screen.queryByPlaceholderText(SPAN_ID_PLACEHOLDER)).toBeNull();
  });

  it('should disable Span ID while Trace ID holds a value', async () => {
    // Pyroscope takes one or the other, so the editor only ever offers one.
    setup({ props: { query: { ...baseQuery, traceIdSelector: ['7c9e66797425440de944be07fc1f90ae'] } } });
    await openOptions();
    expect(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER)).toBeDisabled();
    // The field holding the value stays enabled so it can be cleared.
    expect(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER)).toBeEnabled();
  });

  it('should disable Trace ID while Span ID holds a value', async () => {
    setup({ props: { query: { ...baseQuery, spanSelector: ['64f170a95f537095'] } } });
    await openOptions();
    expect(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER)).toBeDisabled();
    expect(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER)).toBeEnabled();
  });

  it('should leave both selectors enabled when a link carries both', async () => {
    // Neither field can disable the other here, or the state would be unrecoverable.
    setup({
      props: {
        query: {
          ...baseQuery,
          traceIdSelector: ['7c9e66797425440de944be07fc1f90ae'],
          spanSelector: ['64f170a95f537095'],
        },
      },
    });
    await openOptions();
    expect(screen.getByPlaceholderText(TRACE_ID_PLACEHOLDER)).toBeEnabled();
    expect(screen.getByPlaceholderText(SPAN_ID_PLACEHOLDER)).toBeEnabled();
  });
});

async function openOptions() {
  const options = screen.getByText(/Options/);
  expect(options).toBeDefined();
  await userEvent.click(options);
}

function setupDs() {
  const ds = new PyroscopeDataSource({
    name: 'test',
    uid: 'test',
    type: PluginType.datasource,
    access: 'proxy',
    jsonData: {},
    meta: {
      name: '',
      id: '',
      type: PluginType.datasource,
      baseUrl: '',
      info: {
        author: {
          name: '',
        },
        description: '',
        links: [],
        logos: {
          large: '',
          small: '',
        },
        screenshots: [],
        updated: '',
        version: '',
      },
      module: '',
    },
    readOnly: false,
  });

  ds.getProfileTypes = jest.fn().mockResolvedValue([
    {
      label: 'process_cpu - cpu',
      id: 'process_cpu:cpu',
    },
    {
      label: 'memory',
      id: 'memory:memory',
    },
  ] as ProfileTypeMessage[]);

  ds.getLabelNames = jest.fn().mockResolvedValue(['label_one']);

  return ds;
}

const baseQuery: Query = {
  queryType: 'both',
  labelSelector: '',
  profileTypeId: 'process_cpu:cpu',
  refId: 'A',
  maxNodes: 1000,
  groupBy: [],
  limit: 42,
  includeExemplars: false,
  includeHeatmap: false,
  heatmapType: 'individual',
};

function setup(options: { props: Partial<Props> } = { props: {} }) {
  const onChange = jest.fn();
  const utils = render(
    <QueryEditor
      query={baseQuery}
      datasource={setupDs()}
      onChange={onChange}
      onRunQuery={() => {}}
      app={CoreApp.Explore}
      {...options.props}
    />
  );
  return { ...utils, onChange };
}
