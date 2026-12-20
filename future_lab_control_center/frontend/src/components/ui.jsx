import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Info as InfoIcon, Loader2, Lock } from 'lucide-react';

/* Peças visuais compartilhadas. As explicações longas ficam nas dicas (Tip e Info). */

const TIP_WIDTH = 340;

/* Mostra uma explicação ao passar o mouse, focar com o teclado ou tocar. */
export function Tip({ text, children, className = '' }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const [pos, setPos] = useState(null);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const half = Math.min(TIP_WIDTH, window.innerWidth - 24) / 2;
    const left = Math.max(half + 12, Math.min(r.left + r.width / 2, window.innerWidth - half - 12));
    const below = r.top < 190;
    setPos({ left, top: below ? r.bottom + 10 : r.top - 10, below });
  };
  const hide = () => { clearTimeout(timer.current); setPos(null); };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!pos) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('keydown', onKey); };
  }, [pos]);

  if (!text) return children;
  return (
    <span
      ref={ref}
      className={`inline-flex ${className}`}
      onMouseEnter={() => { clearTimeout(timer.current); timer.current = setTimeout(show, 200); }}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {pos && createPortal(
        <span role="tooltip" className={`tip ${pos.below ? 'tip-below' : ''}`} style={{ left: pos.left, top: pos.top, maxWidth: TIP_WIDTH }}>
          {text}
        </span>,
        document.body
      )}
    </span>
  );
}

export function Info({ text }) {
  if (!text) return null;
  return (
    <Tip text={text}>
      <button type="button" className="info" aria-label={typeof text === 'string' ? text : undefined}>
        <InfoIcon className="w-5 h-5" aria-hidden="true" />
      </button>
    </Tip>
  );
}

export function Panel({ title, info, aside, children, className = '' }) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-head">
          <h2 className="panel-title">{title}<Info text={info} /></h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

const BUTTON_KINDS = { default: '', primary: 'btn-primary', stop: 'btn-stop', caution: 'btn-caution', quiet: 'btn-quiet' };

export function Btn({ kind = 'default', busy = false, icon: Icon, tip, className = '', children, ...props }) {
  const button = (
    <button type="button" className={`btn ${BUTTON_KINDS[kind]} ${className}`} {...props}>
      {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : Icon && <Icon className="w-5 h-5" aria-hidden="true" />}
      {children}
    </button>
  );
  // O span em volta mantém a dica funcionando mesmo com o botão bloqueado.
  return tip ? <Tip text={tip} className={/\bw-full\b/.test(className) ? 'w-full' : ''}>{button}</Tip> : button;
}

const DOT_TONES = { ok: 'dot-ok', warn: 'dot-warn', bad: 'dot-bad', off: '' };

export function State({ tone = 'off', children, tip }) {
  const body = <span className="state"><span className={`dot ${DOT_TONES[tone]}`} aria-hidden="true" />{children}</span>;
  return tip ? <Tip text={tip}>{body}</Tip> : body;
}

export function Moves({ children }) {
  return <span className="moves">{children}</span>;
}

export function Locked({ label, why }) {
  return (
    <Tip text={why}>
      <span className="locked" tabIndex={0}><Lock className="w-4 h-4" aria-hidden="true" />{label}</span>
    </Tip>
  );
}

/* Cartão de uma escolha: desenho, nome, dica e um botão. */
export function Tile({ icon: Icon, title, info, moves, children, tone = '' }) {
  return (
    <div className={`tile ${tone}`}>
      <span className="tile-icon" aria-hidden="true"><Icon className="w-8 h-8" /></span>
      <h3 className="tile-title">{title}<Info text={info} /></h3>
      {moves && <Moves>{moves}</Moves>}
      <div className="tile-foot">{children}</div>
    </div>
  );
}

export function Row({ icon: Icon, title, info, moves, state, children }) {
  return (
    <div className="row">
      {Icon && <span className="row-mark" aria-hidden="true"><Icon className="w-6 h-6" /></span>}
      <div className="row-title">
        <span className="inline-flex items-center">{title}<Info text={info} /></span>
        {moves && <Moves>{moves}</Moves>}
        {state}
      </div>
      {children && <div className="row-actions">{children}</div>}
    </div>
  );
}

const NOTICE_TONES = { info: '', warn: 'notice-warn', bad: 'notice-bad', ok: 'notice-ok' };

export function Notice({ tone = 'info', title, children, className = '' }) {
  return (
    <div className={`notice ${NOTICE_TONES[tone]} ${className}`} role={tone === 'bad' ? 'alert' : undefined}>
      {title && <p className="font-semibold">{title}</p>}
      {children}
    </div>
  );
}

export function Fold({ title, children, onToggle, className = '' }) {
  return (
    <details className={`fold ${className}`} onToggle={onToggle && ((e) => onToggle(e.currentTarget.open))}>
      <summary><ChevronDown className="w-5 h-5 fold-arrow" aria-hidden="true" />{title}</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';

/* Vídeo contínuo (MJPEG). O Firefox segue baixando um <img> já removido da tela e
   só aceita 6 conexões por servidor: sem soltar a antiga, a próxima nunca abre. */
function StreamImage({ src, alt, onError }) {
  const ref = useRef(null);
  useEffect(() => {
    const img = ref.current;
    img.src = src;
    return () => { img.src = BLANK; };
  }, [src]);
  return <img ref={ref} alt={alt} onError={onError} className="w-full h-full object-contain" />;
}

export const Stream = (props) => <StreamImage key={props.src} {...props} />;
