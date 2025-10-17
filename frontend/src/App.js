import { useEffect, useState } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const Home = () => {
  const helloWorldApi = async () => {
    try {
      const response = await axios.get(`${API}/`);
      console.log(response.data.message);
    } catch (e) {
      console.error(e, `errored out requesting / api`);
    }
  };

  useEffect(() => {
    helloWorldApi();
  }, []);

  return (
    <div>
      <header className="App-header">
        <a
          className="App-link"
          href="https://emergent.sh"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img alt="emergent" src="https://avatars.githubusercontent.com/in/1201222?s=120&u=2686cf91179bbafbc7a71bfbc43004cf9ae1acea&v=4" />
        </a>
        <p className="mt-5">Building something incredible ~!</p>
        <Link to="/whatsapp" data-testid="whatsapp-link" style={{color:'#61dafb', marginTop: 24}}>Ir a WhatsApp</Link>
      </header>
    </div>
  );
};

const WhatsAppPage = () => {
  const [status, setStatus] = useState(null);
  const [qr, setQr] = useState(null);
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const r = await axios.get(`${API}/wa/status`);
        setStatus(r.data);
      } catch (e) {
        console.error(e);
      }
    };

    const fetchQr = async () => {
      try {
        const r = await axios.get(`${API}/wa/qr`);
        setQr(r.data?.qr || null);
      } catch (e) {
        console.error(e);
      }
    };

    fetchStatus();
    fetchQr();
    const i = setInterval(() => { fetchStatus(); fetchQr(); }, 5000);
    return () => clearInterval(i);
  }, []);

  const sendTest = async () => {
    try {
      const r = await axios.post(`${API}/wa/send`, { to, message });
      alert(`Enviado: ${JSON.stringify(r.data)}`);
    } catch (e) {
      alert(`Error: ${e?.response?.data?.detail || e.message}`);
    }
  };

  return (
    <div className="p-6" data-testid="whatsapp-page">
      <h1 className="text-2xl font-bold" data-testid="whatsapp-title">WhatsApp Gateway</h1>
      <p className="mt-2" data-testid="whatsapp-status">Estado: {status?.status || '...'}</p>
      {qr && status?.status !== 'open' && (
        <div className="mt-4">
          <p className="mb-2">Escanea este QR con WhatsApp (Dispositivos vinculados)</p>
          <img data-testid="whatsapp-qr" src={qr} alt="QR" style={{width: 260, height: 260}} />
        </div>
      )}
      <div className="mt-6">
        <input data-testid="whatsapp-to-input" placeholder="Teléfono con prefijo, ej: 34600111222" value={to} onChange={(e)=>setTo(e.target.value)} style={{padding:8, width: 320}} />
        <input data-testid="whatsapp-msg-input" placeholder="Mensaje" value={message} onChange={(e)=>setMessage(e.target.value)} style={{padding:8, width: 320, marginLeft:12}} />
        <button data-testid="whatsapp-send-btn" onClick={sendTest} style={{marginLeft:12, padding:8}}>Enviar</button>
      </div>
      <Link to="/" data-testid="home-link" style={{display:'inline-block', marginTop:24}}>Volver</Link>
    </div>
  );
};

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />}></Route>
          <Route path="/whatsapp" element={<WhatsAppPage />}></Route>
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;
