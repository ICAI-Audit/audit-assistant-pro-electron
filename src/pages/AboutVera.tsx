import { ArrowUp } from 'lucide-react';
import { VeraLogo } from '@/components/brand/VeraLogo';
import './aboutVera.css';
import { version } from '../../package.json';

// Owner-supplied composition, in supplied order. Designations are not inferred from today's office holders.
const committee = [
  ['CA. Vishal Doshi', 'Chairman, CAQC'],
  ['CA. Pramod Jain', 'Vice-Chairman, CAQC'],
  ['CA. Piyush Sohanrajji Chhajed', 'Member'],
  ['CA. Vishnu Kumar Agarwal', 'Member'],
  ['CA. Babu Abraham Kallivayalil', 'Member'],
  ['CA. Dayaniwas Sharma', 'Member'],
  ['CA. Sripriya Kumar', 'Member'],
  ['CA. Ravi Kumar Patwa', 'Member'],
  ['CA. Abhay Chhajed', 'Member'],
  ['CA. Hans Raj Chugh', 'Member'],
];
const coopted = ['CA. Aniket Sunil Talati', 'CA. Shrenik Mehta', 'CA. Vijay Topatally'].map(name => [name, 'Co-opted Member']);
const studyGroup = [
  ['CA. Sanjib Sanghi', 'Convenor and CCM, ICAI'],
  ['CA. Aniket Sunil Talati', 'Past President, ICAI'],
  ['CA. Vishal Doshi', 'Chairman, CAQC'],
  ['CA. Pramod Jain', 'Vice Chairman, CAQC'],
  ['CA. Dayaniwas Sharma', 'CCM, ICAI'],
  ['CA. Abhay Chhajed', 'CCM, ICAI'],
  ['CA. Aditya Kr. Maheshwari', 'Secretary, EIRC'],
  ...['Venugopal Gella', 'Abhishek Agarwal', 'Amitesh Agarwal', 'Ankit Jallan', 'Lokesh Agarwal', 'Prateek Khemka', 'Rajendra Rampuria', 'Sanjay Kumar Agarwal', 'Shanshank Saboo', 'Shyam Agarwal', 'Sumit Bihani', 'Vikash Parakh', 'Vivek Agarwal'].map(name => [`CA. ${name}`, 'Study Group Member']),
];

function People({ members }: { members: string[][] }) {
  return <ul className="about-people">{members.map(([name, role]) => <li key={name}>
    <span className="about-person-name">{name}</span>
    {!['Member', 'Study Group Member', 'Co-opted Member'].includes(role) && <span className="about-person-role">{role}</span>}
  </li>)}</ul>;
}

/** Jump within the existing scroll container without changing the HashRouter URL. */
function jumpTo(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** Public editorial content only; no client data, storage or editing controls. */
export default function AboutVera() {
  return <article className="about-vera" data-testid="about-vera">
    <header className="about-hero" id="about-top" tabIndex={-1}>
      <div><div className="about-eyebrow">The Institute of Chartered Accountants of India</div>
        <h1>About ICAI VERA</h1>
        <p>A structured digital workspace for the audit journey.</p>
      </div>
      <VeraLogo className="about-logo" />
    </header>

    <section className="about-section about-purpose" id="about-purpose" tabIndex={-1} aria-labelledby="about-purpose-title">
      <h2 id="about-purpose-title">Supporting a more organised audit</h2>
      <p>ICAI VERA supports chartered accountants in planning, documenting and reviewing audit engagements. It brings client and engagement information, audit planning, working papers, evidence, financial statement review and report drafting together in one workspace.</p>
      <p className="about-responsibility">The tool supports professional judgement. Audit procedures, verification, conclusions and final reports remain the auditor's responsibility.</p>
    </section>

    <section className="about-section" id="about-caqc" tabIndex={-1} aria-labelledby="about-caqc-title">
      <div className="about-section-heading"><h2 id="about-caqc-title">ICAI leadership & CAQC</h2><p>Centre for Audit Quality Committee</p></div>
      <p className="about-committee-description">The Centre for Audit Quality Committee (CAQC) of ICAI focuses on supporting members in strengthening audit quality and professional practice.</p>
      <div className="about-leadership"><People members={[[ 'CA. Prasanna Kumar D', 'President, ICAI' ], [ 'CA. Mangesh P. Kinare', 'Vice-President, ICAI' ]]} /></div>
      <h3>Committee members</h3><People members={committee} />
      <h3>Co-opted members</h3><People members={coopted} />
    </section>

    <section className="about-section about-contributors" id="about-contributors" tabIndex={-1} aria-labelledby="about-contributors-title">
      <div className="about-section-heading"><h2 id="about-contributors-title">Conceptualisation, Design &amp; Development Team</h2><p>Study Group for Development of Digital Audit Tools for Members</p></div>
      <People members={studyGroup} />
    </section>

    <footer className="about-footer"><span>ICAI VERA · Version {version}</span><a href="#/about#about-top" onClick={event => { event.preventDefault(); jumpTo('about-top'); }}>Back to top <ArrowUp size={12} aria-hidden="true" /></a></footer>
  </article>;
}
