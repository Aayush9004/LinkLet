import React from 'react';
import chain from './assets/chain.webp';

export function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><i /><i /></span>;
}

export function Intro({ signedIn }) {
  return (
    <div className="intro">
      <div className="intro-copy">
        <h1 id="title">{signedIn ? <>Your link<br /><em>workspace.</em></> : <>Long links.<br /><em>Short work.</em></>}</h1>
        <p className="description">{signedIn
          ? 'Create, share, and manage your short links.'
          : 'Shorten links, share QR codes, and track every click in one place.'}</p>
      </div>
      <img className="chain-art" src={chain} alt="" width="1120" height="747" />
    </div>
  );
}

const features = [
  { icon: 'limit', title: 'Click limits', copy: 'Choose how many visits a link accepts before it closes.' },
  { icon: 'code', title: 'QR sharing', copy: 'Download a scannable code for any link in your collection.' },
  { icon: 'chart', title: 'Click analytics', copy: 'See visit counts and the latest activity for each link.' },
];

export function Features() {
  return (
    <section id="features" className="features" aria-label="Link management features">
      {features.map(({ icon, title, copy }) => (
        <article key={icon} className={'feature-card feature-' + icon}>
          <span className={'feature-icon icon-' + icon} aria-hidden="true"><i /><i /><i /></span>
          <h2>{title}</h2>
          <p>{copy}</p>
        </article>
      ))}
    </section>
  );
}
