import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EntityTagDto, TagDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { EntityTagPicker } from './entity-tag-picker.js';

const { listTagsMock, listTagsForEntityMock, attachTagMock, detachTagMock } = vi.hoisted(() => ({
  listTagsMock: vi.fn(),
  listTagsForEntityMock: vi.fn(),
  attachTagMock: vi.fn(),
  detachTagMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    tagsApi: {
      listTags: listTagsMock,
      listTagsForEntity: listTagsForEntityMock,
      attachTag: attachTagMock,
      detachTag: detachTagMock,
    },
  };
});

function tag(overrides: Partial<TagDto> = {}): TagDto {
  return { id: 't1', name: 'Marketing', archivedAt: null, ...overrides };
}

function attachment(overrides: Partial<EntityTagDto> = {}): EntityTagDto {
  return {
    id: 'et1',
    tagId: 't1',
    entityType: 'synthetic-entity',
    entityId: 'e1',
    tag: tag(),
    ...overrides,
  };
}

/**
 * Deliberately synthetic entityType/entityId — no real taggable module
 * (Company Asset Register, Documents Vault, Client/Vendor Due) exists
 * yet. Using made-up values here is the point: it proves this component
 * hard-codes nothing entity-specific.
 */
function renderPicker() {
  return renderWithProviders(<EntityTagPicker entityType="synthetic-entity" entityId="e1" />);
}

describe('EntityTagPicker', () => {
  it('shows "No tags yet" when nothing is attached', async () => {
    listTagsForEntityMock.mockResolvedValue([]);
    listTagsMock.mockResolvedValue([tag()]);
    renderPicker();

    await waitFor(() => expect(screen.getByText('No tags yet.')).toBeInTheDocument());
  });

  it('renders a chip for each currently attached tag', async () => {
    listTagsForEntityMock.mockResolvedValue([attachment()]);
    listTagsMock.mockResolvedValue([tag()]);
    renderPicker();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
  });

  it('attaching a tag calls the API with tagId/entityType/entityId', async () => {
    listTagsForEntityMock.mockResolvedValue([]);
    listTagsMock.mockResolvedValue([tag({ id: 't2', name: 'Urgent' })]);
    attachTagMock.mockResolvedValue(
      attachment({ tagId: 't2', tag: tag({ id: 't2', name: 'Urgent' }) }),
    );
    const user = userEvent.setup();
    renderPicker();

    await waitFor(() => expect(screen.getByLabelText('Attach a tag')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Attach a tag'), 'Urgent');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() =>
      expect(attachTagMock).toHaveBeenCalledWith({
        tagId: 't2',
        entityType: 'synthetic-entity',
        entityId: 'e1',
      }),
    );
  });

  it('excludes already-attached tags from the "attach a tag" picker', async () => {
    listTagsForEntityMock.mockResolvedValue([attachment()]);
    listTagsMock.mockResolvedValue([tag(), tag({ id: 't2', name: 'Urgent' })]);
    renderPicker();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
    const picker = screen.getByLabelText('Attach a tag');
    expect(picker).toHaveTextContent('Urgent');
    expect(picker).not.toHaveTextContent('Marketing');
  });

  it('detaching a tag calls the API with the attachment id, not the tag id', async () => {
    listTagsForEntityMock.mockResolvedValue([attachment()]);
    listTagsMock.mockResolvedValue([tag()]);
    detachTagMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPicker();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Remove tag Marketing' }));

    await waitFor(() => expect(detachTagMock).toHaveBeenCalledWith('et1'));
  });
});
