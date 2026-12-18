import * as React from 'react';

import { Stack } from '@grafana/ui';

interface EditorRowsProps {
  children: React.ReactNode;
}

export const EditorRows = ({ children }: EditorRowsProps) => {
  return (
    <Stack gap={0.5} direction="column" wrap>
      {children}
    </Stack>
  );
};
