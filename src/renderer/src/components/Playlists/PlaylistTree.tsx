import { reportFailure } from '../../lib/reportFailure'
import { useEffect, useState } from 'react'
import { useAppStore } from '../../state/store'
import { toFileUrl } from '../../lib/fileUrl'
import type { PlaylistItemNode } from '@shared/types'
import { maskForDisplay, usePatientMask } from '../../lib/usePatientMask'
import Masked from '../Masked'
import { activateOnKey } from '../../lib/activateOnKey'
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
}

function ReorderButtons(props: RowButtonsProps): JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 2, flex: 'none' }}>
      <button className="icon-btn" style={{ width: 26, height: 26 }} disabled={!props.canMoveUp} onClick={props.onMoveUp} title="Move up" aria-label="Move up">
        ↑
      </button>
      <button className="icon-btn" style={{ width: 26, height: 26 }} disabled={!props.canMoveDown} onClick={props.onMoveDown} title="Move down" aria-label="Move down">
        ↓
      </button>
      <button className="icon-btn" style={{ width: 26, height: 26, color: 'var(--danger-text)' }} onClick={props.onRemove} title="Remove" aria-label="Remove">
        ✕
      </button>
    </div>
  )
}

function TreeNode({
  node,
  siblings,
  index,
  onAddVideos,
  insideLinkedFolder
}: {
  node: PlaylistItemNode
  siblings: PlaylistItemNode[]
  index: number
  onAddVideos: (groupId: number) => void
  insideLinkedFolder: boolean
}): JSX.Element {
  const [open, setOpen] = useState(true)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(node.name ?? '')
  const [dragOver, setDragOver] = useState(false)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const mask = usePatientMask()
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const setTab = useAppStore((s) => s.setTab)
  const moveItem = useAppStore((s) => s.moveItem)
  const moveItemToGroup = useAppStore((s) => s.moveItemToGroup)
  const removeItem = useAppStore((s) => s.removeItem)
  const renameItem = useAppStore((s) => s.renameItem)
  const rescanLinkedFolder = useAppStore((s) => s.rescanLinkedFolder)
  const patients = useAppStore((s) => s.patients)
  const openRelink = useAppStore((s) => s.openRelink)

  useEffect(() => {
    if (node.kind !== 'group') return
    const clear = (): void => setDragOver(false)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [node.kind])

  const reorderProps: RowButtonsProps = {
    canMoveUp: index > 0,
    canMoveDown: index < siblings.length - 1,
    onMoveUp: () => reportFailure(moveItem(node.id, 'up')),
    onMoveDown: () => reportFailure(moveItem(node.id, 'down')),
    onRemove: () => reportFailure(removeItem(node.id))
  }

  if (node.kind === 'recording') {
    const rec = node.recording
    if (!rec) return <></>
    const active = selectedRecording?.id === rec.id
    const openInPlayer = (): void => {
      const patientId = patients.find((p) => p.assessments.some((a) => a.id === rec.assessmentId))?.id ?? null
      selectRecording(rec, patientId)
      setTab('player')
    }
    return (
      <div
        draggable={!insideLinkedFolder}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', String(node.id))
          e.dataTransfer.effectAllowed = 'move'
        }}
        style={{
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
          tabIndex={0}
          onClick={openInPlayer}
          onKeyDown={(e) => activateOnKey(e, openInPlayer)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: 'pointer' }}
        >
          <div style={{ width: 40, height: 28, borderRadius: 4, overflow: 'hidden', background: '#000', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {rec.thumbPath ? <img src={toFileUrl(rec.thumbPath, thumbVersion)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        onDragOver={
          !isLinked
            ? (e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
              }
            : undefined
        }
        onDragEnter={
          !isLinked
            ? (e) => {
                e.preventDefault()
                setDragOver(true)
              }
            : undefined
        }
        onDragLeave={
          !isLinked
            ? (e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false)
              }
            : undefined
        }
        onDrop={
          !isLinked
            ? (e) => {
                e.preventDefault()
                setDragOver(false)
                const itemId = Number(e.dataTransfer.getData('text/plain'))
                if (Number.isInteger(itemId) && itemId > 0 && itemId !== node.id) reportFailure(moveItemToGroup(itemId, node.id))
              }
            : undefined
        }
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 8,
          background: isLinked ? '#221d12' : '#1b1a2b',
          border: isLinked ? '1px solid #4a3d1c' : dragOver ? '1px dashed var(--mark-green)' : '1px solid #3a2f4f'
        }}
      >
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? 'Collapse group' : 'Expand group'} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', width: 14, padding: 0 }}>
          {open ? '▾' : '▸'}
        </button>
        <span style={{ color: isLinked ? '#f2c14e' : '#b48ee0', flex: 'none', display: 'flex' }}>
          {isLinked ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="#c98a1a" stroke="#f2c14e" strokeWidth={1.2} strokeLinejoin="round">
              <path d="M3 6h6l2 2h10v11H3z" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
              <path d="M4 7h16v12H4zM7 4h10M9 11h6" />
            </svg>
          )}
        </span>
        {renaming ? (
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => {
              setRenaming(false)
              if (renameValue.trim()) reportFailure(renameItem(node.id, renameValue.trim()))
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setRenameValue(node.name ?? '')
                setRenaming(false)
              }
            }}
            style={{ flex: 1, height: 26, fontSize: 14, background: 'var(--bg-input)', border: '1px solid var(--accent)', borderRadius: 4, color: 'var(--text)', padding: '0 6px' }}
          />
        ) : (
          <div
            onDoubleClick={readOnly ? undefined : () => setRenaming(true)}
            style={{ flex: 1, minWidth: 0 }}
            title={readOnly ? undefined : 'Double-click to rename'}
          >
            <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{node.kind === 'linked_folder' ? mask(node.name ?? '') : node.name}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta}</div>
          </div>
        )}
        {isLinked ? (
          <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 4, background: '#4a3d1c', color: '#f2d68a', flex: 'none' }}>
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
            <button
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
          <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => reportFailure(rescanLinkedFolder(node.id), 'Could not rescan that folder.')} title="Rescan this folder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6" />
            </svg>
          </button>
        ) : null}
        {node.kind === 'group' ? (
          <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => onAddVideos(node.id)} title="Add videos to this group">
            +
          </button>
        ) : null}
        {!readOnly ? <ReorderButtons {...reorderProps} /> : null}
      </div>
      {open ? (
        <div style={{ marginLeft: 20, borderLeft: '2px solid var(--border)', paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {node.children.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 0' }}>Empty.</div> : null}
          {node.children.map((child, i) => (
            <TreeNode
              key={child.id}
              node={child}
              siblings={node.children}
              index={i}
              onAddVideos={onAddVideos}
              insideLinkedFolder={isLinked ? true : insideLinkedFolder}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function PlaylistTree({ items, onAddVideos }: { items: PlaylistItemNode[]; onAddVideos: (groupId: number | null) => void }): JSX.Element {
  if (items.length === 0) {
    return <div style={{ padding: '20px 8px', fontSize: 14, color: 'var(--text-muted)', textAlign: 'center' }}>This playlist is empty.</div>
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {items.map((item, i) => (
        <TreeNode key={item.id} node={item} siblings={items} index={i} onAddVideos={onAddVideos} insideLinkedFolder={false} />
      ))}
    </div>
  )
}
