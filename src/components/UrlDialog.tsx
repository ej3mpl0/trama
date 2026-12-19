import { useState } from 'react'
import { ArrowUpRight, ArrowRight, Link2, TriangleAlert, Database } from 'lucide-react'
import { dialog, openAddress, useApp, type Dialog } from '../workspace'
import { hitsUrl, parseLink, linkText, bridgePath } from '../lib/ranges'
import { Modal } from './UI'

export function UrlDialog({ d }: { d: Extract<Dialog, { kind: 'url' }> }) {
  const name = useApp((s) => s.doc.source?.name)
  const [value, setValue] = useState(d.value ?? '')
  const [error, setError] = useState(d.error)
  const close = () => dialog()
  let address: URL | undefined
  try {
    address = parseLink(value, location.origin)
  } catch {
    /* Validate on submit. */
  }
  const submit = () => {
    try {
      openAddress(value, d.reconnect)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Modal
      title={d.reconnect ? 'Reconnect URL' : 'Open from URL'}
      icon={Link2}
      close={close}
      className="url-modal"
      sub={
        d.reconnect
          ? 'Trama will verify the source from ' + name + '.'
          : 'Query a Parquet file directly from a link.'
      }
      foot={
        <>
          <button className="btn outline" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" type="submit" form="open-source" disabled={!value.trim()}>
            {d.reconnect ? 'Reconnect' : error && d.error ? 'Retry' : 'Open URL'}
            <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <form
        id="open-source"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <label className="control">
          <span>Parquet URL</span>
          <input
            data-autofocus
            type="url"
            inputMode="url"
            dir="ltr"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            autoComplete="off"
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setError(undefined)
            }}
            onPaste={(e) => {
              const s = e.clipboardData.getData('text/plain')
              if (s.trim() && linkText(s) !== s) {
                e.preventDefault()
                setValue(linkText(s))
                setError(undefined)
              }
            }}
            placeholder="https://…/file.parquet"
            aria-describedby={error ? 'url-error' : 'url-info'}
            aria-invalid={!!error}
          />
        </label>
        {error && (
          <div role="alert" id="url-error" className="url-error negative">
            <TriangleAlert size={16} />
            <span>{error}</span>
          </div>
        )}
        <p className="hint" id="url-info">
          {address && bridgePath(address)
            ? 'Trama requests the byte ranges it needs from ClickHouse. Queries run in your browser.'
            : 'Use a direct URL that permits browser access. Trama reads large files in sections.'}
          {address?.search && ' URL parameters are used only for this session.'}
        </p>
      </form>
      {!d.reconnect && (
        <button className="url-example" type="button" onClick={() => openAddress(hitsUrl)}>
          <Database size={19} />
          <span>
            <b>Try ClickHouse Hits</b>
            <small>99,997,497 rows · 105 columns · 14.78 GB</small>
          </span>
          <ArrowUpRight size={17} />
        </button>
      )}
    </Modal>
  )
}
