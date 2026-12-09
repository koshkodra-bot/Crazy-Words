import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Logo, Tiles } from '../components/ui';
import './home.css';

export default function Home() {
  return (
    <main className="home">
      <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200 }}>
        <Logo size={88} />
      </motion.div>
      <p className="home-lead">
        9 Buchstaben. 1 geheimer Begriff. Erklär ihn so, dass die anderen draufkommen – aber jedes Wort muss mit einem deiner
        Buchstaben beginnen.
      </p>
      <Tiles letters="AEUKSMBGL" size={56} />
      <p className="home-example">
        «unangenehmes Kind» → <b>K</b>reischt <b>S</b>tändig, <b>A</b>uch <b>B</b>eim <b>E</b>ssen
      </p>
      <div className="home-choose">
        <Link to="/tv" className="choice card">
          <span className="choice-icon" aria-hidden>📺</span>
          <h2>Auf diesem Bildschirm hosten</h2>
          <p>Für den TV oder Laptop: zeigt Code, Begriffe, Timer und Rangliste.</p>
          <span className="btn pink">Spiel erstellen</span>
        </Link>
        <Link to="/play" className="choice card">
          <span className="choice-icon" aria-hidden>📱</span>
          <h2>Mit dem Handy mitspielen</h2>
          <p>Code vom TV eingeben oder einfach den QR-Code scannen.</p>
          <span className="btn mint">Beitreten</span>
        </Link>
      </div>
      <Link to="/admin" className="home-admin">Adminbereich</Link>
    </main>
  );
}
