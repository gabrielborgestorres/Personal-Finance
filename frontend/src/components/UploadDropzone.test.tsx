import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockFetch, renderWithProviders } from '../test/utils';
import { UploadDropzone } from './UploadDropzone';

function choose(name: string) {
  const input = screen.getByLabelText(/Escolha um arquivo/i) as HTMLInputElement;
  const file = new File(['x'], name);
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

describe('<UploadDropzone />', () => {
  it('accepts the legacy .xls format the backend supports and rejects anything else', () => {
    mockFetch(() => undefined);
    const onFile = vi.fn();
    renderWithProviders(<UploadDropzone file={null} onFile={onFile} />);

    expect(screen.getByLabelText(/Escolha um arquivo/i)).toHaveAttribute('accept', expect.stringContaining('.xls'));
    expect(screen.getByText("Arraste uma extrato PDF, CSV, XLSX or XLS aqui")).toBeInTheDocument();

    const xls = choose('march.XLS');
    expect(onFile).toHaveBeenCalledWith(xls);

    choose('notes.txt');
    expect(screen.getByRole('alert')).toHaveTextContent("Apenas PDF, CSV, XLSX or XLS extratos são apoiadas.");
    expect(onFile).toHaveBeenCalledTimes(1);
  });
});
