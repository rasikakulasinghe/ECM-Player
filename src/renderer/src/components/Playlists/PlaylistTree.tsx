import { reportFailure } from '../../lib/reportFailure'
import { useEffect, useRef, useState } from 'react'
import { PLAYLIST_ITEM_DRAG_TYPE, RECORDING_DRAG_TYPE, draggedPlaylistItemId, draggedRecordingId } from '../../lib/dragTypes'
import { addDroppedRecording } from '../../lib/dropRecording'
import { dropMove, dropZone, focusAfterRemove, type DropZone } from '../../lib/playlistDrop'
import { itemCopy } from '../../lib/playlistUndo'
import { cleanIpcError } from '../../lib/ipcError'
import { useAppStore } from '../../state/store'
import { toFileUrl } from '../../lib/fileUrl'
import type { PlaylistItemNode } from '@shared/types'
import { maskForDisplay, usePatientMask } from '../../lib/usePatientMask'
import Masked from '../Masked'
import MaskedInput from '../MaskedInput'
import { activateOnKey } from '../../lib/activateOnKey'
import { isTypingTarget } from '../../lib/isTypingTarget'
import { formatDuration } from '../../lib/formatDuration'

function NewBadge(): JSX.Element {
  return (
    <span
      style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 4, background: 'var(--mark-green)', color: '#06220f', flex: 'none' }}
    >
      NEW
    </span>
  )
}

interface RowButtonsProps {
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
  /** Set for an item inside a group: moves it back to the playlist's top level (F87). */
  onMoveOut?: () => void
}

function ReorderButtons(props: RowButtonsProps): JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 2, flex: 'none' }}>
      {props.onMoveOut ? (
        <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={props.onMoveOut} title="Move out of the group" aria-label="Move out of the group">
          ⇤
        </button>
      ) : null}
      <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} disabled={!props.canMoveUp} onClick={props.onMoveUp} title="Move up" aria-label="Move up">
        ↑
      </button>
      <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} disabled={!props.canMoveDown} onClick={props.onMoveDown} title="Move down" aria-label="Move down">
        ↓
      </button>
      <button type="button" className="icon-btn" style={{ width: 26, height: 26, color: 'var(--danger-text)' }} onClick={props.onRemove} title="Remove" aria-label="Remove">
        ✕
      </button>
    </div>
  )
}

/**
 * ✕ on a playlist item (F87): takes it out, then offers Undo, which puts it (and a group's contents)
 * back at the end of the same group. The recordings themselves are never touched.
 */
const removing = new Set<number>()

async function removeWithUndo(node: PlaylistItemNode, parentGroupId: number | null, label: string): Promise<void> {
  // Asked twice: the second would find it gone and offer an Undo without its hidden rows.
  if (removing.has(node.id)) return
  removing.add(node.id)
  try {
    await removeOnce(node, parentGroupId, label)
  } finally {
    removing.delete(node.id)
  }
}

async function removeOnce(node: PlaylistItemNode, parentGroupId: number | null, label: string): Promise<void> {
  const store = useAppStore.getState()
  const playlistId = store.activePlaylistId
  // Hidden rows (missing recordings, guide §1) come back too.
  const { node: snapshot, complete } = playlistId === null ? { node, complete: true } : await itemCopy(window.api.playlists.getTree, playlistId, node)
  await store.removeItem(node.id)
  if (playlistId === null) return
  store.showUndoToast(`Removed ${label} from the playlist.${complete ? '' : ' Undo brings back only the files that were shown.'}`, () => {
    void window.api.playlists
      .restoreItems(playlistId, parentGroupId, [snapshot])
      // Also after a failure: one to save on disk still put the rows back in memory.
      .finally(() => useAppStore.getState().refreshAfterLibrarySave())
      .then((failures) => {
        if (failures.length) useAppStore.getState().showToast(`Couldn’t put everything back: ${maskForDisplay(failures.slice(0, 3).join('; '))}`, 6000)
      })
      .catch((err: unknown) => useAppStore.getState().showToast(cleanIpcError(err) || 'Couldn’t put the item back.'))
  })
}

function TreeNode({
  node,
  siblings,
  index,
  onAddVideos,
  insideLinkedFolder,
  parentGroupId
}: {
  node: PlaylistItemNode
  siblings: PlaylistItemNode[]
  index: number
  onAddVideos: (groupId: number) => void
  insideLinkedFolder: boolean
  /** The group this item sits in (null at the top level). */
  parentGroupId: number | null
}): JSX.Element {
  const [open, setOpen] = useState(true)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(node.name ?? '')
  // F78: Escape unmounts the input, whose blur must then not commit the rename.
  const renameCancelledRef = useRef(false)
  function startRename(): void {
    renameCancelledRef.current = false
    setRenameValue(node.name ?? '')
    setRenaming(true)
  }
  const row = useRef<HTMLDivElement>(null)
  /** Keeps the focus in the tree when `action` takes it from this row: Delete would then reach the whole playlist (N111). */
  async function keepFocus(action: Promise<unknown>, nextId: number | null): Promise<void> {
    const tree = row.current?.closest('[data-playlist-tree]')
    const hadFocus = !!row.current?.contains(document.activeElement)
    await action
    if (!tree || !hadFocus || nextId === null) return
    // Once the new list is drawn; not if the focus went somewhere on purpose.
    requestAnimationFrame(() => {
      const now = document.activeElement
      if (!now || now === document.body || now.matches(':disabled')) tree.querySelector<HTMLElement>(`[data-tree-item="${nextId}"]`)?.focus()
    })
  }
  // Where a dragged item would land on this row.
  const [zone, setZone] = useState<DropZone | null>(null)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const mask = usePatientMask()
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const setTab = useAppStore((s) => s.setTab)
  const moveItem = useAppStore((s) => s.moveItem)
  const moveItemToGroup = useAppStore((s) => s.moveItemToGroup)
  const renameItem = useAppStore((s) => s.renameItem)
  const rescanLinkedFolder = useAppStore((s) => s.rescanLinkedFolder)
  const patients = useAppStore((s) => s.patients)
  const openRelink = useAppStore((s) => s.openRelink)

  useEffect(() => {
    const clear = (): void => setZone(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])

  const itemLabel =
    node.kind === 'recording' ? (node.recording ? `"${maskForDisplay(node.recording.fileName)}"` : 'the missing file') : `"${maskForDisplay(node.name ?? '')}"`
  const reorderProps: RowButtonsProps = {
    canMoveUp: index > 0,
    canMoveDown: index < siblings.length - 1,
    onMoveUp: () => reportFailure(keepFocus(moveItem(node.id, 'up'), node.id)),
    onMoveDown: () => reportFailure(keepFocus(moveItem(node.id, 'down'), node.id)),
    onRemove: () => reportFailure(keepFocus(removeWithUndo(node, parentGroupId, itemLabel), focusAfterRemove(useAppStore.getState().playlistDetail?.items ?? [], node.id))),
    onMoveOut: parentGroupId !== null && !insideLinkedFolder ? () => reportFailure(keepFocus(moveItemToGroup(node.id, null), node.id)) : undefined
  }

  /**
   * F88 (guide §11 shortcuts): F2 renames and Delete removes the item with the focus on its row or buttons. Where
   * it can't, the key stops here all the same: the whole playlist would take it (N111).
   */
  function onRowKeyDown(e: React.KeyboardEvent): void {
    if ((e.key !== 'F2' && e.key !== 'Delete') || isTypingTarget(e.target, e.key)) return
    // A held key must not go on to the next item.
    if (e.repeat) {
      // Nothing more to do.
    } else if (e.key === 'F2' && node.kind !== 'recording' && !insideLinkedFolder) startRename()
    else if (e.key === 'Delete' && !insideLinkedFolder) reorderProps.onRemove()
    e.preventDefault()
    e.stopPropagation()
  }

  /** What a drag over this row would do; null when it is nothing for this row (a file from Explorer goes to the window). */
  function zoneAt(e: React.DragEvent): DropZone | null {
    if (e.dataTransfer.types.includes(RECORDING_DRAG_TYPE)) return node.kind === 'group' ? 'into' : null
    if (!e.dataTransfer.types.includes(PLAYLIST_ITEM_DRAG_TYPE)) return null
    const box = e.currentTarget.getBoundingClientRect()
    return dropZone(node.kind === 'group', e.clientY - box.top, box.height, open)
  }
  function dropAt(e: React.DragEvent, at: DropZone): void {
    const { playlistDetail } = useAppStore.getState()
    // Handled: neither the list nor the window acts on it as well (N108).
    e.preventDefault()
    if (!playlistDetail) return
    const read = (type: string): string => e.dataTransfer.getData(type)
    const recordingId = draggedRecordingId(read)
    const itemId = draggedPlaylistItemId(read)
    if (recordingId !== null) void addDroppedRecording(recordingId, playlistDetail.id, node.id, node.name ?? '')
    else if (itemId !== null) {
      const move = dropMove(playlistDetail.items, itemId, node.id, at)
      if (move) reportFailure(moveItemToGroup(itemId, move.parentId, move.beforeId))
    }
  }
  function acceptDrag(e: React.DragEvent): void {
    e.preventDefault()
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(RECORDING_DRAG_TYPE) ? 'copy' : 'move'
  }
  // Files inside a linked folder follow the folder: they can't be moved, nor anything put between them.
  const dragProps: React.HTMLAttributes<HTMLDivElement> = insideLinkedFolder
    ? {}
    : {
        draggable: !renaming,
        onDragStart: (e) => {
          e.dataTransfer.setData(PLAYLIST_ITEM_DRAG_TYPE, String(node.id))
          e.dataTransfer.effectAllowed = 'move'
        },
        onDragOver: (e) => {
          const at = zoneAt(e)
          setZone(at)
          if (at) acceptDrag(e)
        },
        onDragLeave: (e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setZone(null)
        },
        onDrop: (e) => {
          const at = zoneAt(e)
          setZone(null)
          if (at) dropAt(e, at)
        }
      }
  const dropLine = zone === 'before' ? 'inset 0 2px var(--mark-green)' : zone === 'after' ? 'inset 0 -2px var(--mark-green)' : undefined

  if (node.kind === 'recording') {
    const rec = node.recording
    if (!rec) {
      // F79: its file is no longer in the library, but the item still counts: show it so it can be removed.
      return (
        <div
          ref={row}
          data-tree-item={node.id}
          tabIndex={0}
          aria-label="Missing file"
          onKeyDown={onRowKeyDown}
          {...dragProps}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 6, boxShadow: dropLine }}
        >
          <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: 'var(--danger-text)' }}>Missing file — no longer in the library</div>
          {!insideLinkedFolder ? <ReorderButtons {...reorderProps} /> : null}
        </div>
      )
    }
    const active = selectedRecording?.id === rec.id
    const openInPlayer = (): void => {
      const patientId = patients.find((p) => p.assessments.some((a) => a.id === rec.assessmentId))?.id ?? null
      selectRecording(rec, patientId)
      setTab('player')
    }
    return (
      <div
        ref={row}
        onKeyDown={onRowKeyDown}
        {...dragProps}
        style={{
          boxShadow: dropLine,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 8px',
          borderRadius: 6,
          background: active ? 'rgba(47,163,191,.18)' : 'transparent'
        }}
      >
        <div
          role="button"
          data-tree-item={node.id}
          tabIndex={0}
          onClick={openInPlayer}
          onKeyDown={(e) => activateOnKey(e, openInPlayer)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: 'pointer' }}
        >
          <div style={{ width: 40, height: 28, borderRadius: 4, overflow: 'hidden', background: '#000', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {rec.thumbPath ? <img src={toFileUrl(rec.thumbPath, thumbVersion)} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Masked text={rec.fileName} /></div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{rec.duration ? formatDuration(rec.duration) : ''}</div>
          </div>
        </div>
        {node.addedAt ? <NewBadge /> : null}
        {!insideLinkedFolder ? <ReorderButtons {...reorderProps} /> : null}
      </div>
    )
  }

  const isLinked = node.kind === 'linked_folder'
  // A linked_folder row is "auto-discovered" (and thus read-only -- no
  // rename/rescan/remove, only the top-level linked folder's own actions
  // apply) exactly when its own parent is itself a linked folder: that's
  // what `insideLinkedFolder` (the prop this node received) already means.
  const readOnly = isLinked && insideLinkedFolder
  const meta = isLinked ? maskForDisplay(node.folderPath ?? '') : `Group · ${node.children.length} item${node.children.length === 1 ? '' : 's'}`

  return (
    // Behind an open linked folder is below its files: the line goes there.
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, boxShadow: open && zone === 'after' ? dropLine : undefined }}>
      <div
        ref={row}
        onKeyDown={onRowKeyDown}
        {...dragProps}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 8,
          background: isLinked ? 'var(--linked-bg)' : 'var(--group-bg)',
          border: isLinked ? '1px solid var(--linked-border)' : zone === 'into' ? '1px dashed var(--mark-green)' : '1px solid var(--group-border)',
          boxShadow: open && zone === 'after' ? undefined : dropLine
        }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${isLinked ? 'linked folder' : 'group'}`}
          style={{ background: 'none', border: 'none', color: 'var(--text-muted)', width: 14, padding: 0 }}
        >
          {open ? '▾' : '▸'}
        </button>
        <span style={{ color: isLinked ? 'var(--linked-icon)' : 'var(--group-icon)', flex: 'none', display: 'flex' }}>
          {isLinked ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--linked-icon-fill)" stroke="var(--linked-icon)" strokeWidth={1.2} strokeLinejoin="round">
              <path d="M3 6h6l2 2h10v11H3z" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
              <path d="M4 7h16v12H4zM7 4h10M9 11h6" />
            </svg>
          )}
        </span>
        {renaming ? (
          <MaskedInput
            autoFocus
            aria-label={isLinked ? 'Linked folder name' : 'Group name'}
            value={renameValue}
            onValue={setRenameValue}
            onBlur={() => {
              setRenaming(false)
              if (!renameCancelledRef.current && renameValue.trim()) reportFailure(renameItem(node.id, renameValue.trim()))
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.stopPropagation()
                renameCancelledRef.current = true
                setRenameValue(node.name ?? '')
                setRenaming(false)
              }
            }}
            style={{ flex: 1, height: 26, fontSize: 14, background: 'var(--bg-input)', border: '1px solid var(--accent)', borderRadius: 4, color: 'var(--text)', padding: '0 6px' }}
          />
        ) : (
          <div
            data-tree-item={node.id}
            tabIndex={readOnly ? undefined : 0}
            onDoubleClick={readOnly ? undefined : startRename}
            style={{ flex: 1, minWidth: 0 }}
            title={readOnly ? undefined : 'Double-click or press F2 to rename; Delete removes it'}
          >
            <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mask(node.name ?? '')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta}</div>
          </div>
        )}
        {isLinked ? (
          <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 4, background: 'var(--linked-border)', color: 'var(--linked-badge-text)', flex: 'none' }}>
            LINKED
          </span>
        ) : null}
        {node.addedAt ? <NewBadge /> : null}
        {readOnly ? (
          <span style={{ fontSize: 10, color: 'var(--text-faint)', flex: 'none' }} title="Auto-discovered inside a linked folder -- managed by the top-level linked folder's rescan/remove.">
            read-only
          </span>
        ) : null}
        {isLinked && node.missing && !readOnly ? (
          <>
            <span style={{ fontSize: 11, color: 'var(--danger-text)', flex: 'none' }} title={maskForDisplay(node.folderPath ?? '')}>
              not found
            </span>
            <button type="button"
              className="btn"
              style={{ height: 26, padding: '0 8px', fontSize: 11 }}
              onClick={() => openRelink({ kind: 'linked_folder', itemId: node.id, deadPath: node.folderPath ?? '' })}
            >
              Locate&hellip;
            </button>
          </>
        ) : null}
        {isLinked && node.missing && readOnly ? (
          <span style={{ fontSize: 11, color: 'var(--danger-text)', flex: 'none' }} title={maskForDisplay(node.folderPath ?? '')}>
            not found
          </span>
        ) : null}
        {isLinked && !node.missing && !readOnly ? (
          <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => reportFailure(rescanLinkedFolder(node.id), 'Could not rescan that folder.')} title="Rescan this folder" aria-label="Rescan this folder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6" />
            </svg>
          </button>
        ) : null}
        {node.kind === 'group' ? (
          <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => onAddVideos(node.id)} title="Add videos to this group" aria-label="Add videos to this group">
            +
          </button>
        ) : null}
        {!readOnly ? <ReorderButtons {...reorderProps} /> : null}
      </div>
      {open ? (
        <div
          style={{ marginLeft: 20, borderLeft: '2px solid var(--border)', paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 4 }}
          // Beside its items, or in an empty group: into the group too.
          onDragOver={(e) => {
            if (node.kind === 'group' && !e.defaultPrevented && zoneAt(e)) acceptDrag(e)
          }}
          onDrop={(e) => {
            if (node.kind === 'group' && !e.defaultPrevented && zoneAt(e)) dropAt(e, 'into')
          }}
        >
          {node.children.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 0' }}>Empty.</div> : null}
          {node.children.map((child, i) => (
            <TreeNode
              key={child.id}
              node={child}
              siblings={node.children}
              index={i}
              onAddVideos={onAddVideos}
              insideLinkedFolder={isLinked ? true : insideLinkedFolder}
              parentGroupId={node.id}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function PlaylistTree({ items, onAddVideos }: { items: PlaylistItemNode[]; onAddVideos: (groupId: number | null) => void }): JSX.Element {
  const moveItemToGroup = useAppStore((s) => s.moveItemToGroup)
  if (items.length === 0) {
    return <div style={{ padding: '20px 8px', fontSize: 14, color: 'var(--text-muted)', textAlign: 'center' }}>This playlist is empty.</div>
  }
  return (
    <div
      data-playlist-tree=""
      // Room below the last item to drop on.
      style={{ display: 'flex', flexDirection: 'column', gap: 4, boxSizing: 'border-box', minHeight: '100%', paddingBottom: 40 }}
      // F87: an item dropped on the list itself (not on an item) goes to the end of the top level.
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PLAYLIST_ITEM_DRAG_TYPE)) e.preventDefault()
      }}
      onDrop={(e) => {
        if (e.defaultPrevented) return
        const itemId = draggedPlaylistItemId((type) => e.dataTransfer.getData(type))
        if (itemId === null) return
        e.preventDefault()
        if (items[items.length - 1]?.id !== itemId) reportFailure(moveItemToGroup(itemId, null, null))
      }}
    >
      {items.map((item, i) => (
        <TreeNode key={item.id} node={item} siblings={items} index={i} onAddVideos={onAddVideos} insideLinkedFolder={false} parentGroupId={null} />
      ))}
    </div>
  )
}
