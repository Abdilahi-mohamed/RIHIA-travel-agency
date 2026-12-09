import { Fragment, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import './landing.css'
import './auth.css'
import './features.css'
import './rihla-theme.css'

type RegistrationType = 'cumrah' | 'hajj' | 'visitors'
type View = 'overview' | RegistrationType | 'registration-detail' | 'flights' | 'flight-detail' | 'recycle' | 'users' | `new-${RegistrationType}` | 'new-user'
type PassportScan = { filename: string; originalName: string; mimetype: string }
type Registration = { _id: string; fullName: string; phone: string; passportNumber: string; date: string; goDate: string; backDate: string; hotel?: string; places?: string; reference: string; moneyAmount: number; paid: boolean; passportScan?: PassportScan; createdAt?: string }
type FlightGroup = { type: RegistrationType; goDate: string; backDate: string; passengerCount: number; passengers: (Pick<Registration, '_id' | 'fullName' | 'phone' | 'passportNumber' | 'date' | 'goDate' | 'backDate' | 'hotel' | 'places' | 'reference' | 'moneyAmount' | 'paid' | 'passportScan'> & { type: RegistrationType })[] }
type DeletedRecord = { _id: string; originalId: string; recordType: RegistrationType | 'user'; record: Registration & Partial<AuthUser>; deletedAt: string; deletedBy?: { fullName?: string; username?: string } }
type AuthUser = { id: string; fullName: string; email?: string; username: string; branch: 'hargeisa' | 'jidda'; profileImage: boolean; logoImage?: boolean; createdAt?: string }
type Stats = { byType: { type: RegistrationType; count: number; money: number; paid: number }[]; total: number; totalMoney: number; totalPaid: number; totalUnpaid: number }
const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const BRAND_LOGO = '/rihla-logo.webp'
const labels: Record<RegistrationType, string> = { cumrah: 'Cumrah', hajj: 'Hajj', visitors: 'Visitor' }
const emptyForm = { fullName: '', phone: '', passportNumber: '', date: '', goDate: '', backDate: '', hotel: '', places: '', reference: '', moneyAmount: '' }
type UserFormData = { email: string; username: string; password: string; confirmPassword: string; branch: AuthUser['branch'] }
const emptyUser: UserFormData = { email: '', username: '', password: '', confirmPassword: '', branch: 'hargeisa' }
const initialStats: Stats = { byType: [], total: 0, totalMoney: 0, totalPaid: 0, totalUnpaid: 0 }

function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => { try { return JSON.parse(localStorage.getItem('cabiir-user') || 'null') } catch { return null } })
  const [authScreen, setAuthScreen] = useState<'welcome' | 'login'>('welcome')
  const [view, setView] = useState<View>('overview')
  const [records, setRecords] = useState<Registration[]>([])
  const [flightGroups, setFlightGroups] = useState<FlightGroup[]>([])
  const [selectedFlightGroup, setSelectedFlightGroup] = useState<FlightGroup | null>(null)
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecord[]>([])
  const [users, setUsers] = useState<AuthUser[]>([])
  const [stats, setStats] = useState(initialStats)
  const [editing, setEditing] = useState<Registration | null>(null)
  const [selectedRegistration, setSelectedRegistration] = useState<{ type: RegistrationType; record: Registration } | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [passportFile, setPassportFile] = useState<File | null>(null)
  const [userForm, setUserForm] = useState(emptyUser)
  const [mobileNav, setMobileNav] = useState(false)
  const [profile, setProfile] = useState('')
  const [logo, setLogo] = useState('')
  const [notice, setNotice] = useState('')
  const dashboard = authUser?.branch || 'hargeisa'
  const headers = () => ({ Authorization: `Bearer ${localStorage.getItem('cabiir-token') || ''}` })
  const logout = () => { localStorage.removeItem('cabiir-token'); localStorage.removeItem('cabiir-user'); setAuthUser(null); setAuthScreen('welcome'); setView('overview') }
  const loadStats = async () => { const response = await fetch(`${API}/overview`, { headers: headers() }); if (response.ok) setStats(await response.json()) }
  const loadRecords = async (type: RegistrationType) => { try { const response = await fetch(`${API}/${type}`, { headers: headers() }); if (response.ok) setRecords(await response.json()) } catch { setNotice('API unavailable. Start the backend to load records.') } }
  const loadFlights = async () => {
    try {
      const response = await fetch(`${API}/flights`, { headers: headers() })
      if (response.ok) setFlightGroups((await response.json()).groups)
      else setNotice('Could not load flight groups.')
    } catch { setNotice('API unavailable. Start the backend to load flight groups.') }
  }
  const loadRecycle = async () => { const response = await fetch(`${API}/recycle-bin`, { headers: headers() }); if (response.ok) setDeletedRecords(await response.json()) }
  const loadUsers = async () => { const response = await fetch(`${API}/users`, { headers: headers() }); if (response.ok) setUsers(await response.json()) }
  useEffect(() => { if (!authUser) return; if (view === 'overview') loadStats(); if (view === 'flights') loadFlights(); if (view === 'recycle') loadRecycle(); if (view === 'users') loadUsers(); if (view === 'cumrah' || view === 'hajj' || view === 'visitors') loadRecords(view) }, [view, authUser])
  useEffect(() => { if (authUser?.profileImage) fetch(`${API}/manager/profile`, { headers: headers() }).then(response => response.ok ? response.blob() : Promise.reject()).then(blob => setProfile(URL.createObjectURL(blob))).catch(() => setProfile('')); if (authUser?.logoImage) fetch(`${API}/manager/logo`, { headers: headers() }).then(response => response.ok ? response.blob() : Promise.reject()).then(blob => setLogo(URL.createObjectURL(blob))).catch(() => setLogo('')) }, [authUser])
  useEffect(() => { const name = document.querySelector('.manager strong'); if (!name || !authUser) return; const edit = async () => { const fullName = prompt('Full name', authUser.fullName); const username = prompt('Username', authUser.username); if (!fullName || !username) return; const response = await fetch(`${API}/manager/account`, { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName, username }) }); const data = await response.json(); if (response.ok) { const nextUser = { ...authUser, fullName: data.fullName, username: data.username }; setAuthUser(nextUser); localStorage.setItem('cabiir-user', JSON.stringify(nextUser)); setNotice('Profile details updated.') } else setNotice(data.message || 'Profile update failed.') }; name.addEventListener('click', edit); return () => name.removeEventListener('click', edit) }, [authUser])
  useEffect(() => { const openUserForm = () => { setUserForm(emptyUser); setView('new-user'); setMobileNav(false) }; window.addEventListener('open-user-form', openUserForm); return () => window.removeEventListener('open-user-form', openUserForm) }, [])
  const openForm = (type: RegistrationType, record?: Registration) => { setView(`new-${type}`); setEditing(record || null); setForm(record ? { ...emptyForm, ...record, moneyAmount: String(record.moneyAmount) } : emptyForm); setPassportFile(null); setMobileNav(false) }
  const openRegistrationDetails = (type: RegistrationType, record: Registration) => { setSelectedRegistration({ type, record }); setView('registration-detail'); setMobileNav(false) }
  const openFlightDetails = (group: FlightGroup) => { setSelectedFlightGroup(group); setView('flight-detail') }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const type = view.replace('new-', '') as RegistrationType
    const { places, ...common } = form
    const payload = { ...common, ...(type === 'visitors' ? { places } : {}), moneyAmount: Number(form.moneyAmount) }
    const body: FormData | string = passportFile ? new FormData() : JSON.stringify(payload)
    if (body instanceof FormData && passportFile) {
      Object.entries(payload).forEach(([key, value]) => body.append(key, String(value)))
      body.append('passportScan', passportFile)
    }
    const response = await fetch(`${API}/${type}${editing ? `/${editing._id}` : ''}`, {
      method: editing ? 'PUT' : 'POST',
      headers: passportFile ? headers() : { ...headers(), 'Content-Type': 'application/json' },
      body
    })
    if (response.ok) {
      setNotice(editing ? 'Record updated.' : 'Registration saved.')
      setEditing(null)
      setPassportFile(null)
      setView(type)
      await Promise.all([loadRecords(type), loadStats(), loadFlights()])
    } else {
      const data = await response.json().catch(() => ({}))
      setNotice(data.message || 'Could not save this registration.')
    }
  }
  const updatePaid = async (type: RegistrationType, id: string, paid: boolean) => { const response = await fetch(`${API}/${type}/${id}/payment`, { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ paid }) }); if (response.ok) { setRecords(records.map(record => record._id === id ? { ...record, paid } : record)); setSelectedRegistration(current => current?.record._id === id ? { ...current, record: { ...current.record, paid } } : current); await loadStats() } }
  const remove = async (type: RegistrationType, id: string) => { if (!confirm('Move this registration to the Recycle Bin?')) return; const response = await fetch(`${API}/${type}/${id}`, { method: 'DELETE', headers: headers() }); if (response.ok) { setRecords(records.filter(record => record._id !== id)); setNotice('Record moved to the Recycle Bin.'); await Promise.all([loadStats(), loadFlights()]) } else { const data = await response.json().catch(() => ({})); setNotice(data.message || `Delete failed (${response.status}).`) } }
  const restore = async (id: string) => { const response = await fetch(`${API}/recycle-bin/${id}/restore`, { method: 'POST', headers: headers() }); if (response.ok) { setDeletedRecords(deletedRecords.filter(record => record._id !== id)); setNotice('Record restored.'); await Promise.all([loadStats(), loadFlights()]) } }
  const permanentlyDelete = async (id: string) => { if (!confirm('Permanently delete this record? This cannot be undone.')) return; const response = await fetch(`${API}/recycle-bin/${id}`, { method: 'DELETE', headers: headers() }); if (response.ok) { setDeletedRecords(deletedRecords.filter(record => record._id !== id)); setNotice('Record permanently deleted.'); await loadStats() } else { const data = await response.json().catch(() => ({})); setNotice(data.message || `Delete failed (${response.status}).`) } }
  const submitUser = async (event: FormEvent) => { event.preventDefault(); const response = await fetch(`${API}/auth/register`, { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ ...userForm, fullName: userForm.username }) }); const data = await response.json(); if (response.ok) { setNotice(`${userForm.branch === 'jidda' ? 'Jidda' : 'Hargeisa'} user created.`); setUserForm(emptyUser); setView('users'); await loadUsers() } else setNotice(data.message || 'Could not create user.') }
  const deleteUser = async (id: string) => { if (!confirm('Delete this user?')) return; const response = await fetch(`${API}/users/${id}`, { method: 'DELETE', headers: headers() }); if (response.ok) { setUsers(users.filter(user => user.id !== id)); setNotice('User deleted.') } else { const data = await response.json().catch(() => ({})); setNotice(data.message || `Delete failed (${response.status}).`) } }
  const uploadProfile = async (file?: File) => { if (!file) return; const body = new FormData(); body.append('profile', file); const response = await fetch(`${API}/manager/profile`, { method: 'PUT', headers: headers(), body }); if (response.ok) { setProfile(URL.createObjectURL(file)); await uploadLogo(file); setNotice('Profile and dashboard logo updated.') } }
  const uploadLogo = async (file?: File) => { if (!file) return; const body = new FormData(); body.append('logo', file); const response = await fetch(`${API}/manager/logo`, { method: 'PUT', headers: headers(), body }); if (response.ok) { setLogo(URL.createObjectURL(file)); setNotice('Dashboard logo updated.') } }
  const downloadPassport = async (type: RegistrationType, id: string, name: string) => {
    const response = await fetch(`${API}/${type}/${id}/passport-scan`, { headers: headers() })
    if (!response.ok) { setNotice('Could not download the passport scan.'); return }
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
  }
  const viewPassport = async (type: RegistrationType, id: string) => {
    const preview = window.open('about:blank', '_blank')
    if (!preview) { setNotice('Allow pop-ups to view the passport scan.'); return }
    preview.opener = null
    try {
      const response = await fetch(`${API}/${type}/${id}/passport-scan?view=true`, { headers: headers() })
      if (!response.ok) throw new Error('Could not open the passport scan.')
      const url = URL.createObjectURL(await response.blob())
      preview.location.href = url
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      preview.close()
      setNotice(error instanceof Error ? error.message : 'Could not open the passport scan.')
    }
  }
  const login = async (username: string, password: string) => { const response = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }); const data = await response.json(); if (!response.ok) throw new Error(data.message); localStorage.setItem('cabiir-token', data.token); localStorage.setItem('cabiir-user', JSON.stringify(data.user)); setAuthUser(data.user); setView('overview') }
  if (!authUser) return authScreen === 'welcome' ? <Welcome onLogin={() => setAuthScreen('login')} /> : <Login onLogin={login} onBack={() => setAuthScreen('welcome')} />
  const navItems = ['cumrah', 'hajj', 'visitors'] as RegistrationType[]
  const registrationListType: RegistrationType | null = view === 'cumrah' || view === 'hajj' || view === 'visitors' ? view : view === 'registration-detail' ? selectedRegistration?.type || null : null
  return <div className={`app ${dashboard}`}>
    <aside className={mobileNav ? 'sidebar open' : 'sidebar'}>
      <div className="manager"><img src={profile || `https://ui-avatars.com/api/?name=${encodeURIComponent(authUser.fullName)}&background=a55704&color=fff`} alt={authUser.fullName} /><div><strong>{authUser.fullName}</strong></div>{dashboard === 'hargeisa' && <label className="upload">Edit<input type="file" accept="image/*" onChange={event => uploadProfile(event.target.files?.[0])} /></label>}<button className="close-nav" aria-label="Close navigation" onClick={() => setMobileNav(false)}>×</button></div>
      <nav aria-label="Workspace">
        <button className={view === 'overview' ? 'active' : ''} onClick={() => { setView('overview'); setMobileNav(false) }}><SidebarIcon name="overview" />Overview</button>
        {navItems.map(item => <button key={item} className={view === item ? 'active' : ''} onClick={() => { setView(item); setMobileNav(false) }}><SidebarIcon name={item} />{labels[item]} Registrations</button>)}
        <button className={view === 'flights' || view === 'flight-detail' ? 'active' : ''} onClick={() => { setView('flights'); setMobileNav(false) }}><span className="sidebar-icon sidebar-flight-icon" aria-hidden="true">✈</span>Flights</button>
        {dashboard === 'hargeisa' && <button className={view === 'users' ? 'active' : ''} onClick={() => { setView('users'); setMobileNav(false) }}><SidebarIcon name="users" />Create Users</button>}
      </nav>
      <div className="sidebar-footer"><button className={view === 'recycle' ? 'active' : ''} onClick={() => { setView('recycle'); setMobileNav(false) }}><SidebarIcon name="recycle" />Recycle Bin</button><button onClick={logout}><SidebarIcon name="logout" />Log out</button><small><img className="sidebar-footer-logo" src={logo || BRAND_LOGO} alt="" />© 2026 RIHLA Travel Agency</small></div>
    </aside>
    <main>
      <header><button className="mobile-toggle" onClick={() => setMobileNav(true)}>☰</button><div><div className="crumb">{dashboard}</div><h1>{view === 'overview' ? `${authUser.fullName}, welcome back` : view === 'registration-detail' ? `${labels[selectedRegistration?.type || 'cumrah']} Registration Details` : view === 'flight-detail' ? `${labels[selectedFlightGroup?.type || 'cumrah']} Flight Details` : view === 'flights' ? 'Flights' : view === 'recycle' ? 'Recycle Bin' : view === 'users' ? 'Created users' : view === 'new-user' ? 'Create user' : view.startsWith('new-') ? `${editing ? 'Edit' : 'Register'} ${labels[view.replace('new-', '') as RegistrationType]}` : `${labels[view as RegistrationType]} Registrations`}</h1></div><div className="header-actions"><span className="date">{new Date().toLocaleDateString()}</span></div></header>
      {notice && <div className="notice">{notice}<button onClick={() => setNotice('')}>×</button></div>}
      {view === 'overview' ? <Overview stats={stats} dashboard={dashboard} />
        : view === 'flights' || view === 'flight-detail' ? null
          : view === 'recycle' ? <RecycleBin records={deletedRecords} restore={restore} permanentlyDelete={permanentlyDelete} />
            : view === 'users' ? <UsersTable users={users} deleteUser={deleteUser} />
              : view === 'new-user' ? <UserForm form={userForm} setForm={setUserForm} submit={submitUser} />
                : view.startsWith('new-') ? <RegistrationForm type={view.replace('new-', '') as RegistrationType} form={form} setForm={setForm} submit={submit} editing={editing} passportFile={passportFile} setPassportFile={setPassportFile} downloadPassport={downloadPassport} onCancel={() => { setEditing(null); setPassportFile(null); setView(editing ? (view.replace('new-', '') as RegistrationType) : 'overview') }} />
                  : null}
      {registrationListType && <div hidden={view === 'registration-detail'}><RegistrationTable key={registrationListType} type={registrationListType} records={records} openForm={openForm} openDetails={openRegistrationDetails} remove={remove} dashboard={dashboard} /></div>}
      {view === 'registration-detail' && selectedRegistration && <RegistrationDetailsPage type={selectedRegistration.type} record={records.find(record => record._id === selectedRegistration.record._id) || selectedRegistration.record} onBack={() => setView(selectedRegistration.type)} updatePaid={updatePaid} downloadPassport={downloadPassport} viewPassport={viewPassport} />}
      {(view === 'flights' || view === 'flight-detail') && <div hidden={view === 'flight-detail'}><FlightsSection groups={flightGroups} openFlight={openFlightDetails} /></div>}
      {view === 'flight-detail' && selectedFlightGroup && <FlightDetailsPage group={selectedFlightGroup} onBack={() => setView('flights')} downloadPassport={downloadPassport} viewPassport={viewPassport} />}
    </main>
  </div>
}

type SidebarIconName = 'overview' | RegistrationType | 'users' | 'recycle' | 'logout'
function SidebarIcon({ name }: { name: SidebarIconName }) {
  const paths: Record<SidebarIconName, string[]> = {
    overview: ['M3 10.5 12 3l9 7.5', 'M5.5 9.5V21h13V9.5', 'M9.5 21v-7h5v7'],
    cumrah: ['M4 7.5 12 4l8 3.5v13H4z', 'M4 7.5 12 11l8-3.5', 'M12 11v9.5', 'M8 9.2v1.6'],
    hajj: ['m12 3 2.4 5.3L20 6l-2.2 5.4L22 14l-5.7 1.7L17 22l-5-3.5L7 22l.7-6.3L2 14l4.2-2.6L4 6l5.6 2.3z'],
    visitors: ['M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2', 'M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M17 11a4 4 0 0 0 0-8', 'M21 21v-2a4 4 0 0 0-3-3.9'],
    users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M20 8v6', 'M17 11h6'],
    recycle: ['M7 7h10l-2.5-2.5', 'M17 7l2 3.5', 'M19 14l-5 8-2.5-3', 'M12 19H6l-2-3.5', 'M5 13l3-5'],
    logout: ['M10 4H5v16h5', 'M14 8l4 4-4 4', 'M8 12h10'],
  }
  return <svg className="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name].map((path, index) => <path key={index} d={path} />)}</svg>
}

function Welcome({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="landing">
      <header className="landing-header">
        <a className="landing-brand"><img src={BRAND_LOGO} alt="RIHLA Travel Agency" /></a>
        <nav><a href="#about">Ku saabsan</a><a href="#services">Adeegyada</a><button onClick={onLogin}>Login</button></nav>
      </header>
      <section className="landing-hero" id="about">
        <div className="hero-copy">
          <span className="eyebrow">RIHLA Travel Agency</span>
          <h1>Ku soo dhawoow<br /><b>RIHLA Travel Agency.</b></h1>
          <p>RIHLA Travel Agency waa shirkad ka shaqaysa adeegyada safarrada iyo socdaallada, iyadoo dadka u fududaysa safarrada Sucuudiga, Hajjka, Cumrada, dalxiisyada iyo safarrada kala duwan ee meelo badan oo dunida ah.</p>
        </div>
        <div className="logo-panel"><div className="rihla-logo" /><span className="route route-one">✦ Jeddah</span><span className="route route-two">Hargeisa ◇</span></div>
      </section>
      <section className="landing-services" id="services" aria-labelledby="landing-services-title">
        <div className="landing-services-heading">
          <span className="eyebrow">Adeegyada RIHLA</span>
          <h2 id="landing-services-title">Adeegyada Cumrada</h2>
          <p lang="ar" dir="rtl">شركة رحلة الحج والعمرة</p>
        </div>
        <ul className="landing-service-list">
          <li><span aria-hidden="true">🎟️</span><strong>Fiisaha</strong></li>
          <li><span aria-hidden="true">✈️</span><strong>Ticket Go &amp; Back</strong></li>
          <li><span aria-hidden="true">🏨</span><strong>Hotelska Maka &amp; Madina</strong></li>
          <li><span aria-hidden="true">🚌</span><strong>Gaadiidka</strong></li>
          <li><span aria-hidden="true">🕌</span><strong>Booqashooyinka</strong></li>
          <li><span aria-hidden="true">✨</span><strong>Culimo ku hagaysa</strong></li>
        </ul>
        <div className="landing-contact-list">
          <article className="landing-contact-card">
            <span className="landing-contact-icon" aria-hidden="true">☎</span>
            <div><h3>Kala Soo Xidhiidh</h3><a href="tel:0633803333">063-3803333</a></div>
          </article>
          <article className="landing-contact-card">
            <span className="landing-contact-icon" aria-hidden="true">⌖</span>
            <div><h3>Xafiiska</h3><p>Xafiisku wuxuu ku yaallaa Masjid Cali Matan, xaggiisa galbeed.</p></div>
          </article>
        </div>
      </section>
      <figure className="landing-hajj-photo">
        <div className="landing-hajj-image-frame">
          <img src="/landing-kaaba-hajj-4k.jpg" alt="Kacbada iyo dadka xajka gudanaya ee Masjidka Xaramka" width={3840} height={2693} loading="lazy" decoding="async" />
          <span className="landing-hajj-light-rays" aria-hidden="true" />
        </div>
        <figcaption>
          Sawir: <a href="https://commons.wikimedia.org/wiki/File:The_Kaaba_during_Hajj_-_edited.jpg" target="_blank" rel="noreferrer">Adli Wahid, tafatiray Basile Morin · Wikimedia Commons</a>
          {' · '}<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
        </figcaption>
      </figure>
    </div>
  )
}
function Login({ onLogin, onBack }: { onLogin: (username: string, password: string) => Promise<void>; onBack: () => void }) {
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [showPassword, setShowPassword] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [forgotPassword, setForgotPassword] = useState(false); const [resetIdentifier, setResetIdentifier] = useState('')
  const submitLogin = async (event: FormEvent) => { event.preventDefault(); setError(''); try { await onLogin(username, password) } catch (loginError) { setError(loginError instanceof Error ? loginError.message : 'Unable to sign in.') } }
  const submitForgotPassword = async (event: FormEvent) => { event.preventDefault(); setError(''); try { const response = await fetch(`${API}/auth/forgot-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: resetIdentifier }) }); const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Unable to reset password.'); setNotice(data.message); setForgotPassword(false); setResetIdentifier('') } catch (resetError) { setError(resetError instanceof Error ? resetError.message : 'Unable to send reset request.') } }
  return <div className="auth-page"><button className="auth-back" onClick={onBack}>← Back to welcome</button><div className="auth-card"><div className="auth-logo"><img src={BRAND_LOGO} alt="RIHLA Travel Agency" /></div><span className="eyebrow">{forgotPassword ? 'Password recovery' : 'Secure workspace access'}</span><h1>{forgotPassword ? 'Forgot password' : 'Welcome back'}</h1><p>{forgotPassword ? 'Enter your username or email and we will guide the reset request.' : 'Sign in to your assigned travel operations dashboard.'}</p>{error && <div className="auth-error">{error}</div>}{notice && <div className="auth-success">{notice}</div>}{forgotPassword ? <form onSubmit={submitForgotPassword}><label><span>Username or email</span><input required value={resetIdentifier} onChange={event => setResetIdentifier(event.target.value)} /></label><button className="primary auth-submit" type="submit">Send reset request <span>→</span></button><button className="auth-switch" type="button" onClick={() => { setForgotPassword(false); setError('') }}>Back to login</button></form> : <form onSubmit={submitLogin}><label><span>Username</span><input required autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} /></label><label><span>Password</span><div className="password-input"><input required type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showPassword && <path d="m4 4 16 16" />}</svg></button></div></label><button className="primary auth-submit" type="submit">Login <span>→</span></button></form>}{!forgotPassword && <button className="auth-switch" type="button" onClick={() => { setForgotPassword(true); setError('') }}>Forgot password?</button>}</div></div>
}
type ChartSlice = { label: string; value: number; color: string }
function DonutChart({ title, items, centerValue, centerLabel }: { title: string; items: ChartSlice[]; centerValue: string; centerLabel: string }) {
  const total = items.reduce((sum, item) => sum + item.value, 0)
  const circumference = 2 * Math.PI * 60
  const segments = items.map((item, index) => {
    const length = total ? item.value / total * circumference : 0
    const precedingValue = items.slice(0, index).reduce((sum, precedingItem) => sum + precedingItem.value, 0)
    return { ...item, length, offset: total ? precedingValue / total * circumference : 0 }
  })
  return (
    <article className="dashboard-chart">
      <h3>{title}</h3>
      <div className="dashboard-chart-content">
        <div className="donut-visual" role="img" aria-label={`${title}: ${items.map(item => `${item.label} ${total ? Math.round(item.value / total * 100) : 0}%`).join(', ')}`}>
          <svg viewBox="0 0 144 144" aria-hidden="true">
            <circle className="donut-track" cx="72" cy="72" r="60" />
            {segments.filter(segment => segment.length > 0).map(segment => {
              const visibleLength = segment.length - Math.min(6, segment.length / 2)
              return <circle key={segment.label} cx="72" cy="72" r="60" stroke={segment.color} strokeDasharray={`${visibleLength} ${circumference - visibleLength}`} strokeDashoffset={-segment.offset} />
            })}
          </svg>
          <div className="donut-center"><strong>{centerValue}</strong><small>{centerLabel}</small></div>
        </div>
        <ul className="chart-legend">
          {items.map(item => <li key={item.label}><span className="chart-legend-dot" style={{ backgroundColor: item.color }} /><span className="chart-legend-label">{item.label}</span><strong>{total ? Math.round(item.value / total * 100) : 0}%</strong></li>)}
        </ul>
      </div>
    </article>
  )
}
function Overview({ stats, dashboard }: { stats: Stats; dashboard: string }) {
  const metric = (type: RegistrationType) => stats.byType.find(item => item.type === type)?.count || 0
  return <section className="content overview-content">
    <div className="welcome"><div><span className="eyebrow">{dashboard} office</span><h2>Operations at a glance</h2><p>Live totals from the shared MongoDB workspace.</p></div><div className="welcome-orb">✈</div></div>
    <div className="stat-grid overview-grid">
      <div className="stat"><span className="stat-icon teal">◈</span><div><small>Cumrah registrations</small><strong>{metric('cumrah')}</strong><em>Live records</em></div></div>
      <div className="stat"><span className="stat-icon orange">✦</span><div><small>Hajj registrations</small><strong>{metric('hajj')}</strong><em>Live records</em></div></div>
      <div className="stat"><span className="stat-icon blue">◌</span><div><small>Visitor registrations</small><strong>{metric('visitors')}</strong><em>Live records</em></div></div>
      <div className="stat"><span className="stat-icon teal">Σ</span><div><small>Total registrations</small><strong>{stats.total}</strong><em>Across all journeys</em></div></div>
      <div className="stat"><span className="stat-icon orange">$</span><div><small>Total money amount</small><strong>${stats.totalMoney.toLocaleString()}</strong><em>All registrations</em></div></div>
      <div className="stat"><span className="stat-icon blue">✓</span><div><small>Paid / unpaid</small><strong>${stats.totalPaid.toLocaleString()}</strong><em>${stats.totalUnpaid.toLocaleString()} unpaid</em></div></div>
    </div>
    <div className="dashboard-charts">
      <DonutChart title="Registration distribution" centerValue={stats.total.toLocaleString()} centerLabel="registrations" items={[
        { label: 'Cumrah', value: metric('cumrah'), color: '#a55704' },
        { label: 'Hajj', value: metric('hajj'), color: '#2e7d32' },
        { label: 'Visitor', value: metric('visitors'), color: '#2563a8' }
      ]} />
    </div>
  </section>
}
function RegistrationForm({ type, form, setForm, submit, editing, passportFile, setPassportFile, downloadPassport, onCancel }: { type: RegistrationType; form: typeof emptyForm; setForm: (form: typeof emptyForm) => void; submit: (event: FormEvent) => void; editing: Registration | null; passportFile: File | null; setPassportFile: (file: File | null) => void; downloadPassport: (type: RegistrationType, id: string, name: string) => void; onCancel: () => void }) { const field = (name: keyof typeof emptyForm, label: string, required = true, inputType = 'text') => <label><span>{label}{!required && <i>Optional</i>}</span><input required={required} min={inputType === 'number' ? 0 : undefined} type={inputType} value={form[name]} onChange={event => setForm({ ...form, [name]: event.target.value })} /></label>; return <section className="content form-page"><form onSubmit={submit}><div className="form-heading"><div><span className="eyebrow">Registration details</span><h2>{editing ? 'Update details' : `New ${labels[type]} registration`}</h2><p>Required fields keep each journey ready for the team.</p></div><span className="form-badge">{labels[type]}</span></div><div className="form-grid">{field('fullName', 'Full name')}{field('phone', 'Phone number', true, 'tel')}{field('passportNumber', 'Passport number')}{field('date', 'Registration date', true, 'date')}{field('goDate', 'Go date', true, 'date')}{field('backDate', 'Back date', true, 'date')}{type === 'visitors' && field('places', 'Places to visit')}{field('hotel', 'Hotel', false)}{field('reference', 'Reference')}{field('moneyAmount', 'Money amount (USD)', true, 'number')}<div className="passport-upload"><label htmlFor="passport-scan"><span>Passport Scan <i>Optional · PDF, JPG, JPEG, PNG · up to 5 MB</i></span><input id="passport-scan" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={event => setPassportFile(event.target.files?.[0] || null)} /></label>{passportFile && <small>Selected: {passportFile.name}</small>}{editing?.passportScan && <button type="button" className="action" onClick={() => downloadPassport(type, editing._id, editing.passportScan!.originalName)}>Download current scan</button>}</div></div><div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel</button><button type="submit" className="primary">{editing ? 'Save changes' : 'Save registration'} <span>→</span></button></div></form></section> }
function UserForm({ form, setForm, submit }: { form: UserFormData; setForm: (form: UserFormData) => void; submit: (event: FormEvent) => void }) {
  const field = (name: keyof UserFormData, label: string, type = 'text') => <label><span>{label}</span><input required type={type} minLength={name === 'username' ? 3 : name === 'password' || name === 'confirmPassword' ? 6 : undefined} value={form[name]} onChange={event => setForm({ ...form, [name]: event.target.value })} /></label>
  return <section className="content form-page"><form onSubmit={submit}><div className="form-heading"><div><span className="eyebrow">Hargeisa access</span><h2>Create a user</h2><p>Only Hargeisa managers can create Hargeisa or Jidda accounts.</p></div><span className="form-badge">Hargeisa admin</span></div><div className="form-grid">{field('email', 'Email', 'email')}{field('username', 'Username')}{field('password', 'Password', 'password')}{field('confirmPassword', 'Confirm password', 'password')}<label><span>Dashboard branch</span><select required value={form.branch} onChange={event => setForm({ ...form, branch: event.target.value === 'jidda' ? 'jidda' : 'hargeisa' })}><option value="hargeisa">Hargeisa</option><option value="jidda">Jidda</option></select></label></div><div className="form-actions"><button className="primary" type="submit">Create user <span>→</span></button></div></form></section>
}
function RegistrationTable({ type, records, openForm, openDetails, remove, dashboard }: { type: RegistrationType; records: Registration[]; openForm: (type: RegistrationType, record?: Registration) => void; openDetails: (type: RegistrationType, record: Registration) => void; remove: (type: RegistrationType, id: string) => void; dashboard: string }) {
  const [search, setSearch] = useState('')
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  const normalizedSearch = search.trim().toLowerCase()
  const filteredRecords = records.filter(record =>
    !normalizedSearch || [record.fullName, record.phone, record.passportNumber]
      .some(value => value.toLowerCase().includes(normalizedSearch))
  )

  return (
    <section className="content">
      <div className="table-heading registration-heading">
        <div>
          <span className="eyebrow">Shared records</span>
          <h2>{labels[type]} registrations</h2>
          <p>Records are visible to both branches.</p>
        </div>
        <label className="registration-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          <input type="search" aria-label={`Search ${labels[type]} registrations`} placeholder="Search name, phone, or passport" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        {dashboard === 'hargeisa' && <button className="primary add-registration" onClick={() => openForm(type)}>＋ Add {labels[type]}</button>}
      </div>
      <div className="table-wrap">
        <table className="registration-table">
          <thead><tr><th>Customer</th><th>Passport Number</th><th>Go Date</th><th>Back Date</th><th>Phone</th><th>Actions</th></tr></thead>
          <tbody>
            {filteredRecords.length ? filteredRecords.map(record => <tr className="registration-row registration-row-clickable" key={record._id} onClick={() => openDetails(type, record)}>
              <td data-label="Customer"><button className="customer-open" onClick={event => { event.stopPropagation(); openDetails(type, record) }}>{record.fullName}</button></td>
              <td data-label="Passport Number">{record.passportNumber}</td>
              <td data-label="Go Date">{formatDate(record.goDate)}</td>
              <td data-label="Back Date">{formatDate(record.backDate)}</td>
              <td data-label="Phone">{record.phone}</td>
              <td data-label="Actions"><button className="action" onClick={event => { event.stopPropagation(); openForm(type, record) }}>Edit</button><button className="action danger" onClick={event => { event.stopPropagation(); remove(type, record._id) }}>Delete</button></td>
            </tr>) : <tr><td colSpan={6} className="empty">{records.length ? 'No matching registrations.' : 'No registrations yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}
function RegistrationDetailsPage({ type, record, onBack, updatePaid, downloadPassport, viewPassport }: { type: RegistrationType; record: Registration; onBack: () => void; updatePaid: (type: RegistrationType, id: string, paid: boolean) => void; downloadPassport: (type: RegistrationType, id: string, name: string) => void; viewPassport: (type: RegistrationType, id: string) => Promise<void> }) {
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  const item = (label: string, value: string) => <div className="registration-info"><span>{label}</span><strong>{value || '—'}</strong></div>
  return <section className="content registration-details-page">
    <button className="secondary details-back" onClick={onBack}>← Back to {labels[type]} registrations</button>
    <div className="details-page-heading"><div><span className="eyebrow">{labels[type]} registration</span><h2>{record.fullName}</h2><p>Registration information and travel details</p></div><span className="form-badge">{labels[type]}</span></div>
    <div className="registration-info-grid">
      {item('Phone', record.phone)}
      {item('Passport number', record.passportNumber)}
      {item('Registration date', formatDate(record.date))}
      {item('Go date · Departure', formatDate(record.goDate))}
      {item('Back date · Return', formatDate(record.backDate))}
      {item('Reference', record.reference)}
      {item('Money amount', `$${(record.moneyAmount || 0).toLocaleString()}`)}
      <div className="registration-info"><span>Payment status</span><label className="detail-paid"><input className="paid-checkbox" type="checkbox" checked={Boolean(record.paid)} onChange={event => updatePaid(type, record._id, event.target.checked)} /><span>{record.paid ? 'Paid' : 'Unpaid'}</span></label></div>
      {item('Hotel', record.hotel || '—')}
      {type === 'visitors' && item('Places to visit', record.places || '—')}
      <div className="registration-info passport-info"><span>Passport scan</span>{record.passportScan ? <div className="passport-actions"><button className="action" onClick={() => viewPassport(type, record._id)}>View</button><button className="action" onClick={() => downloadPassport(type, record._id, record.passportScan!.originalName)}>Download</button></div> : <strong>Not uploaded</strong>}</div>
    </div>
  </section>
}
function FlightsSection({ groups, openFlight }: { groups: FlightGroup[]; openFlight: (group: FlightGroup) => void }) {
  const [openedCategory, setOpenedCategory] = useState<RegistrationType | null>(null)
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'
  const types: RegistrationType[] = ['cumrah', 'hajj', 'visitors']
  return (
    <section className="content flights-page">
      <div className="table-heading">
        <div>
          <span className="eyebrow">Passenger manifest</span>
          <h2>Flights by travel dates</h2>
          <p>Groups are split by registration type and matching Go/Back dates.</p>
        </div>
        <span className="form-badge">{groups.length} flight groups</span>
      </div>
      <div className="flight-categories">
        {types.map(type => {
          const typedGroups = groups
            .filter(group => group.type === type)
            .sort((left, right) => right.goDate.localeCompare(left.goDate) || left.backDate.localeCompare(right.backDate))
          const categoryOpen = openedCategory === type
          return (
            <section className={categoryOpen ? 'flight-category is-open' : 'flight-category'} key={type}>
              <button
                className="flight-category-heading"
                aria-expanded={categoryOpen}
                onClick={() => {
                  setOpenedCategory(categoryOpen ? null : type)
                }}
              >
                <span className="flight-category-title"><h3>{labels[type]} Flights</h3><small>{typedGroups.length} {typedGroups.length === 1 ? 'group' : 'groups'}</small></span>
                <b aria-hidden="true">{categoryOpen ? '−' : '+'}</b>
              </button>
              {categoryOpen && <div className="flight-category-content">
                {typedGroups.length ? (
                  <div className="flight-groups">
                    {typedGroups.map(group => {
                      return (
                        <article className="flight-group" key={`${group.type}|${group.goDate}|${group.backDate}`}>
                          <button className="flight-summary" aria-label={`Open ${labels[group.type]} flight departing ${formatDate(group.goDate)} and returning ${formatDate(group.backDate)}`} onClick={() => openFlight(group)}>
                            <span><small>Departure · Go Date</small><strong>{formatDate(group.goDate)}</strong></span>
                            <span><small>Return · Back Date</small><strong>{formatDate(group.backDate)}</strong></span>
                            <span className="flight-passengers"><strong>{group.passengerCount}</strong><small>{group.passengerCount === 1 ? 'passenger' : 'passengers'}</small></span>
                            <b aria-hidden="true">→</b>
                          </button>
                        </article>
                      )
                    })}
                  </div>
                ) : <div className="flight-empty"><strong>No {labels[type]} flight groups</strong><p>Groups appear when registrations have Go and Back dates.</p></div>}
              </div>}
            </section>
          )
        })}
      </div>
    </section>
  )
}
function FlightDetailsPage({ group, onBack, downloadPassport, viewPassport }: { group: FlightGroup; onBack: () => void; downloadPassport: (type: RegistrationType, id: string, name: string) => void; viewPassport: (type: RegistrationType, id: string) => Promise<void> }) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  return (
    <section className="content flight-details-page">
      <button className="secondary details-back" onClick={onBack}>← Back to Flights</button>
      <div className="details-page-heading">
        <div>
          <span className="eyebrow">{labels[group.type]} flight group</span>
          <h2>{formatDate(group.goDate)} · {formatDate(group.backDate)}</h2>
          <p>Departure · Go Date / Return · Back Date</p>
        </div>
        <span className="form-badge">{group.passengerCount} {group.passengerCount === 1 ? 'passenger' : 'passengers'}</span>
      </div>
      <div className="table-wrap flight-details-table">
        <table>
          <thead><tr><th>Passenger</th><th>Passport number</th><th>Go date</th><th>Back date</th><th>Phone</th></tr></thead>
          <tbody>{group.passengers.map(passenger => {
            const expanded = expandedId === passenger._id
            const toggle = () => setExpandedId(expanded ? null : passenger._id)
            return <Fragment key={`${passenger.type}-${passenger._id}`}>
              <tr className={expanded ? 'flight-passenger-row expanded' : 'flight-passenger-row'} onClick={toggle}>
                <td data-label="Passenger"><button className="flight-passenger-toggle" aria-expanded={expanded} onClick={event => { event.stopPropagation(); toggle() }}><span>{passenger.fullName}</span><span className="expand-indicator" aria-hidden="true">{expanded ? '−' : '+'}</span></button></td>
                <td data-label="Passport number">{passenger.passportNumber}</td>
                <td data-label="Go date">{formatDate(passenger.goDate)}</td>
                <td data-label="Back date">{formatDate(passenger.backDate)}</td>
                <td data-label="Phone">{passenger.phone}</td>
              </tr>
              {expanded && <tr className="flight-passenger-details-row">
                <td colSpan={5}>
                  <div className="registration-info-grid flight-passenger-detail-grid">
                    <div className="registration-info"><span>Registration date</span><strong>{formatDate(passenger.date)}</strong></div>
                    <div className="registration-info"><span>Hotel</span><strong>{passenger.hotel || '—'}</strong></div>
                    {group.type === 'visitors' && <div className="registration-info"><span>Places to visit</span><strong>{passenger.places || '—'}</strong></div>}
                    <div className="registration-info"><span>Money amount</span><strong>${(passenger.moneyAmount || 0).toLocaleString()}</strong></div>
                    <div className="registration-info"><span>Payment status</span><strong>{passenger.paid ? 'Paid' : 'Unpaid'}</strong></div>
                    <div className="registration-info"><span>Reference</span><strong>{passenger.reference || '—'}</strong></div>
                    <div className="registration-info passport-info"><span>Passport scan</span>{passenger.passportScan ? <div className="passport-actions"><button className="action" onClick={event => { event.stopPropagation(); void viewPassport(passenger.type, passenger._id) }}>View</button><button className="action" onClick={event => { event.stopPropagation(); void downloadPassport(passenger.type, passenger._id, passenger.passportScan!.originalName) }}>Download</button></div> : <strong>Not uploaded</strong>}</div>
                  </div>
                </td>
              </tr>}
            </Fragment>
          })}</tbody>
        </table>
      </div>
    </section>
  )
}
function RecycleBin({ records, restore, permanentlyDelete }: { records: DeletedRecord[]; restore: (id: string) => void; permanentlyDelete: (id: string) => void }) { return <section className="content"><div className="table-heading"><div><span className="eyebrow">Archived records</span><h2>Recycle Bin</h2><p>Deleted records stay here until restored or permanently removed.</p></div><span className="form-badge">{records.length} archived</span></div><div className="table-wrap"><table><thead><tr><th>Customer</th><th>Type</th><th>Original data</th><th>Deleted by</th><th>Deleted date</th><th>Actions</th></tr></thead><tbody>{records.length ? records.map(item => <tr key={item._id}><td data-label="Customer"><strong>{item.record.fullName || item.record.username}</strong><small>{item.record.phone || item.record.branch}</small></td><td data-label="Type">{item.recordType === 'user' ? 'User account' : `${labels[item.recordType]} registration`}</td><td data-label="Original data">{item.recordType === 'user' ? item.record.username : `${item.record.reference || '—'} · $${(item.record.moneyAmount || 0).toLocaleString()}`}</td><td data-label="Deleted by">{item.deletedBy?.fullName || item.deletedBy?.username || 'Unknown'}</td><td data-label="Deleted date">{new Date(item.deletedAt).toLocaleDateString()}</td><td data-label="Actions"><button className="action" onClick={() => alert(`${item.record.fullName || item.record.username}\n${item.recordType}\nDeleted by: ${item.deletedBy?.fullName || 'Unknown'}`)}>View</button><button className="action" onClick={() => restore(item._id)}>Restore</button><button className="action danger" onClick={() => permanentlyDelete(item._id)}>Permanently delete</button></td></tr>) : <tr><td colSpan={6} className="empty">The Recycle Bin is empty.</td></tr>}</tbody></table></div></section> }
function UsersTable({ users, deleteUser }: { users: AuthUser[]; deleteUser: (id: string) => void }) { const editUser = async (user: AuthUser) => { const fullName = prompt('Full name', user.fullName); const username = prompt('Username', user.username); const email = prompt('Email', user.email || ''); if (!fullName || !username || !email) return; const response = await fetch(`${API}/users/${user.id}`, { method: 'PUT', headers: { Authorization: `Bearer ${localStorage.getItem('cabiir-token') || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName, username, email }) }); if (response.ok) location.reload() }; const changePassword = async (user: AuthUser) => { const password = prompt('New password (at least 6 characters)'); if (!password || password.length < 6) return; const response = await fetch(`${API}/users/${user.id}/password`, { method: 'PATCH', headers: { Authorization: `Bearer ${localStorage.getItem('cabiir-token') || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password, confirmPassword: password }) }); if (response.ok) alert('Password changed securely.') }; return <section className="content"><div className="table-heading"><div><span className="eyebrow">Branch accounts</span><h2>Created users</h2><p>Passwords are never displayed.</p></div><button className="primary" onClick={() => window.dispatchEvent(new Event('open-user-form'))}>＋ Create user</button></div><div className="table-wrap"><table><thead><tr><th>Full name</th><th>Username</th><th>Dashboard</th><th>Created date</th><th>Actions</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td data-label="Full name"><strong>{user.fullName}</strong></td><td data-label="Username">{user.username}</td><td data-label="Dashboard">{user.branch}</td><td data-label="Created date">{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}</td><td data-label="Actions"><button className="action" onClick={() => editUser(user)}>Edit</button><button className="action" onClick={() => changePassword(user)}>Change password</button><button className="action danger" onClick={() => deleteUser(user.id)}>Delete</button></td></tr>)}</tbody></table></div></section> }
export default App
