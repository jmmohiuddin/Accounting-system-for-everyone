import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CaptureDropzone } from './capture-dropzone';

function receipt(name = 'receipt.jpg') {
  return new File(['x'], name, { type: 'image/jpeg' });
}

describe('CaptureDropzone', () => {
  it('offers a click path AND a camera path, both visible and keyboard-reachable (never hover-only)', async () => {
    const user = userEvent.setup();
    render(<CaptureDropzone label="Attach the receipt" onFilesSelected={vi.fn()} />);

    // A-05: both paths exist without hovering anything.
    const choose = screen.getByRole('button', { name: 'Choose a file' });
    const camera = screen.getByRole('button', { name: 'Take a photo' });
    expect(choose).toBeVisible();
    expect(camera).toBeVisible();

    await user.tab();
    expect(choose).toHaveFocus();
    await user.tab();
    expect(camera).toHaveFocus();
  });

  it('drives the camera input with `capture="environment"` for phone-first capture (§15/UX-09)', () => {
    render(<CaptureDropzone label="Attach the receipt" onFilesSelected={vi.fn()} />);

    const cameraInput = screen.getByLabelText('Attach the receipt — take a photo');
    expect(cameraInput).toHaveAttribute('capture', 'environment');
    expect(cameraInput).toHaveAttribute('type', 'file');
    // The desktop path is never hidden — a browser that ignores `capture`
    // falls back to the picker rather than losing the button.
    expect(screen.getByLabelText('Attach the receipt — choose a file')).not.toHaveAttribute(
      'capture',
    );
  });

  it('accepts a file from the picker', async () => {
    const user = userEvent.setup();
    const onFilesSelected = vi.fn();
    render(<CaptureDropzone label="Attach the receipt" onFilesSelected={onFilesSelected} />);

    await user.upload(screen.getByLabelText('Attach the receipt — choose a file'), receipt());
    expect(onFilesSelected).toHaveBeenCalledOnce();
    expect(onFilesSelected.mock.calls[0]![0][0].name).toBe('receipt.jpg');
  });

  it('accepts a dropped file, as an enhancement on top of the buttons', () => {
    const onFilesSelected = vi.fn();
    const { container } = render(
      <CaptureDropzone label="Attach the receipt" onFilesSelected={onFilesSelected} />,
    );

    const zone = container.querySelector('.border-dashed')!;
    fireEvent.dragEnter(zone);
    fireEvent.drop(zone, { dataTransfer: { files: [receipt('bill.pdf')] } });
    expect(onFilesSelected).toHaveBeenCalledOnce();
  });

  it('read-only shows the proof and REMOVES the capture surface entirely (§6.4)', async () => {
    const user = userEvent.setup();
    const onFilesSelected = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(
      <CaptureDropzone
        label="Attach the receipt"
        onFilesSelected={onFilesSelected}
        onRemove={onRemove}
        readOnly
        files={[{ id: 'f1', name: 'august-rent.pdf', status: 'attached', onOpen: vi.fn() }]}
      />,
    );

    // Not a greyed dropzone — no dropzone. A Viewer shown a greyed-out
    // dropzone concludes the receipt failed to upload.
    expect(screen.queryByRole('button', { name: 'Choose a file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take a photo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(container.querySelector('.opacity-50')).toBeNull();

    // But the proof itself is fully there, and openable.
    expect(screen.getByRole('button', { name: 'august-rent.pdf' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'august-rent.pdf' }));
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it('read-only with no proof still explains the absence (§11.3)', () => {
    render(<CaptureDropzone label="Attach the receipt" onFilesSelected={vi.fn()} readOnly />);
    // "No receipt was attached" must be distinguishable from "it failed to
    // load", which a silent blank cannot do.
    expect(screen.getByText('No proof attached to this entry')).toBeInTheDocument();
    expect(screen.getByText(/will be listed here/)).toBeInTheDocument();
  });

  it('disabled KEEPS the capture surface, dims it, and says why', async () => {
    const user = userEvent.setup();
    const onFilesSelected = vi.fn();
    const { container } = render(
      <CaptureDropzone
        label="Attach the receipt"
        onFilesSelected={onFilesSelected}
        disabled
        disabledReason="August is locked. Reopen the period to change what is attached."
      />,
    );

    const choose = screen.getByRole('button', { name: 'Choose a file' });
    expect(choose).toBeInTheDocument();
    expect(choose).toBeDisabled();
    expect(container.querySelector('.opacity-50')).not.toBeNull();
    // A-05: the reason is rendered, not hidden in a tooltip.
    expect(screen.getByText(/August is locked/)).toBeInTheDocument();
    expect(screen.getByText(/Not right now/)).toBeInTheDocument();
    expect(screen.queryByText(/Read-only/)).not.toBeInTheDocument();

    await user.upload(screen.getByLabelText('Attach the receipt — choose a file'), receipt());
    expect(onFilesSelected).not.toHaveBeenCalled();
  });

  it('names an icon-only remove control (A-02) and carries file status as a word', () => {
    render(
      <CaptureDropzone
        label="Attach the receipt"
        onFilesSelected={vi.fn()}
        onRemove={vi.fn()}
        files={[
          { id: 'f1', name: 'receipt.jpg', status: 'uploading' },
          { id: 'f2', name: 'broken.jpg', status: 'failed', errorText: 'That file was too large.' },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: 'Remove receipt.jpg' })).toBeInTheDocument();
    // A-03/D6: status is a word, never a spinner or a red border alone.
    expect(screen.getByText(/Uploading/)).toBeInTheDocument();
    expect(screen.getByText(/That file was too large/)).toBeInTheDocument();
  });

  it('associates its error message with the region and announces it (§11.2/A-11)', () => {
    render(
      <CaptureDropzone
        label="Attach the receipt"
        onFilesSelected={vi.fn()}
        error="That file was 12 MB and the limit is 10 MB. Try photographing it again at a lower resolution."
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Couldn't do that");
    const region = screen.getByRole('region', { name: 'Attach the receipt' });
    expect(region.getAttribute('aria-describedby')).toContain(alert.id);
  });
});
