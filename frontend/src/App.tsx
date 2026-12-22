import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import CameraCapture from './CameraCapture'
import './App.css'
import './landing.css'
import './auth.css'
import './features.css'
import './rihla-theme.css'
import './liquid.css'

type RegistrationType = 'cumrah' | 'hajj' | 'visitors'
type View = 'reports' | 'overview' | RegistrationType | 'registration-detail' | 'flights' | 'flight-manage' | 'recycle' | 'users' | 'edit-user' | 'edit-account' | 'change-user-password' | `new-${RegistrationType}` | 'new-user'
type PassportScan = { filename: string; originalName: string; mimetype: string }
type Registration = { _id: string; registrationNumber?: number; fullName: string; phone?: string; passportNumber: string; date: string; goDate: string; backDate: string; hotel?: string; places?: string; reference: string; moneyAmount: number; paid: boolean; photo?: PassportScan; passportScan?: PassportScan; createdAt?: string }
type FlightGroup = { flightNumber?: number; type: RegistrationType; goDate: string; backDate: string; passengerCount: number; passengers: (Pick<Registration, '_id' | 'registrationNumber' | 'fullName' | 'phone' | 'passportNumber' | 'date' | 'goDate' | 'backDate' | 'hotel' | 'places' | 'reference' | 'moneyAmount' | 'paid' | 'passportScan' | 'photo'> & { type: RegistrationType })[] }
type DeletedRecord = { _id: string; originalId: string; recordType: RegistrationType | 'user'; record: Registration & Partial<AuthUser>; deletedAt: string; deletedBy?: { fullName?: string; username?: string } }
type AuthUser = { id: string; fullName: string; email?: string; username: string; branch: 'hargeisa' | 'jidda'; role?: 'manager' | 'superadmin'; profileImage: boolean; logoImage?: boolean; createdAt?: string }
type Stats = { monthly?: { month: string; count: number; paidCount: number }[]; byType: { type: RegistrationType; count: number; paidCount: number; money: number; paid: number }[]; total: number; totalMoney: number; totalPaid: number; totalUnpaid: number }
const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api')
const loginRetryDelays = [0, 1500, 3500, 5000]
const BRAND_LOGO = '/rihla-logo.webp'
const labels: Record<RegistrationType, string> = { cumrah: 'Cumrah', hajj: 'Hajj', visitors: 'Visitor' }
const emptyForm = { fullName: '', phone: '', passportNumber: '', date: '', goDate: '', backDate: '', hotel: '', places: '', reference: '', moneyAmount: '', paid: false }
type UserFormData = { fullName: string; email: string; username: string; password: string; confirmPassword: string; branch: AuthUser['branch'] }
type UserDetailsForm = { fullName: string; email: string; username: string; password: string; confirmPassword: string }
type PasswordFormData = { password: string; confirmPassword: string }
const emptyUser: UserFormData = { fullName: '', email: '', username: '', password: '', confirmPassword: '', branch: 'hargeisa' }

const utcDayFromDateInput = (date: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const timestamp = Date.UTC(year, month - 1, day)
  const normalized = new Date(timestamp)
  return normalized.getUTCFullYear() === year && normalized.getUTCMonth() === month - 1 && normalized.getUTCDate() === day
    ? timestamp
    : null
}

const flightDateStatus = (goDate: string, backDate: string, today: Date) => {
  const goDay = utcDayFromDateInput(goDate)
  const backDay = utcDayFromDateInput(backDate)
  if (goDay === null || backDay === null) return null

  const todayDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  if (todayDay < goDay) return { kind: 'pending', label: 'Pending' }
  if (todayDay > backDay) return { kind: 'expired', label: "Time's over" }

  const daysLeft = Math.round((backDay - todayDay) / 86_400_000)
  return { kind: 'active', label: `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` }
}

function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => { try { return JSON.parse(localStorage.getItem('cabiir-user') || 'null') } catch { return null } })
  const [authScreen, setAuthScreen] = useState<'welcome' | 'login'>('welcome')
  const [view, setView] = useState<View>('overview')
  const [records, setRecords] = useState<Registration[]>([])
  const [flightGroups, setFlightGroups] = useState<FlightGroup[]>([])
  const [selectedFlightGroup, setSelectedFlightGroup] = useState<FlightGroup | null>(null)
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecord[]>([])
  const [users, setUsers] = useState<AuthUser[]>([])
  const [editing, setEditing] = useState<Registration | null>(null)
  const [selectedRegistration, setSelectedRegistration] = useState<{ type: RegistrationType; record: Registration } | null>(null)
  const [registrationReturnView, setRegistrationReturnView] = useState<View | null>(null)
  const [formReturnView, setFormReturnView] = useState<View | null>(null)
  const [selectedFlightType, setSelectedFlightType] = useState<RegistrationType>('cumrah')
  const [form, setForm] = useState(emptyForm)
  const [passportFile, setPassportFile] = useState<File | null>(null)
  const [userForm, setUserForm] = useState(emptyUser)
  const [userDetailsForm, setUserDetailsForm] = useState<UserDetailsForm>({ fullName: '', email: '', username: '', password: '', confirmPassword: '' })
  const [passwordForm, setPasswordForm] = useState<PasswordFormData>({ password: '', confirmPassword: '' })
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [profile, setProfile] = useState('')
  const [logo, setLogo] = useState('')
  const [notice, setNotice] = useState('')
  const dashboard = authUser?.branch || 'hargeisa'
  const headers = () => ({ Authorization: `Bearer ${localStorage.getItem('cabiir-token') || ''}` })
  const logout = () => { localStorage.removeItem('cabiir-token'); localStorage.removeItem('cabiir-user'); setAuthUser(null); setAuthScreen('welcome'); setView('overview') }
  const loadRecords = async (type: RegistrationType) => { try { const response = await fetch(`${API}/${type}`, { headers: headers() }); if (response.ok) setRecords(await response.json()) } catch { setNotice('API unavailable. Start the backend to load records.') } }
  const loadFlights = async (): Promise<FlightGroup[] | null> => {
    try {
      const response = await fetch(`${API}/flights`, { headers: headers() })
      if (response.ok) {
        const groups: FlightGroup[] = (await response.json()).groups
        setFlightGroups(groups)
        return groups
      }
      setNotice('Could not load flight groups.')
    } catch { setNotice('API unavailable. Start the backend to load flight groups.') }
    return null
  }
  const loadRecycle = async () => { const response = await fetch(`${API}/recycle-bin`, { headers: headers() }); if (response.ok) setDeletedRecords(await response.json()) }
  const loadUsers = async () => { const response = await fetch(`${API}/users`, { headers: headers() }); if (response.ok) setUsers(await response.json()) }
  useEffect(() => { if (!authUser) return; if (view === 'flights') loadFlights(); if (view === 'recycle') loadRecycle(); if (view === 'users') loadUsers(); if (view === 'cumrah' || view === 'hajj' || view === 'visitors') loadRecords(view) }, [view, authUser])
  useEffect(() => { if (authUser?.profileImage) fetch(`${API}/manager/profile`, { headers: headers() }).then(response => response.ok ? response.blob() : Promise.reject()).then(blob => setProfile(URL.createObjectURL(blob))).catch(() => setProfile('')); if (authUser?.logoImage) fetch(`${API}/manager/logo`, { headers: headers() }).then(response => response.ok ? response.blob() : Promise.reject()).then(blob => setLogo(URL.createObjectURL(blob))).catch(() => setLogo('')) }, [authUser])
  useEffect(() => { const openUserForm = () => { setUserForm(emptyUser); setView('new-user'); setMobileNav(false) }; window.addEventListener('open-user-form', openUserForm); return () => window.removeEventListener('open-user-form', openUserForm) }, [])
  const openForm = (type: RegistrationType, record?: Registration, returnView?: View) => { setView(`new-${type}`); setFormReturnView(returnView || null); setEditing(record || null); setForm(record ? { ...emptyForm, ...record, moneyAmount: String(record.moneyAmount) } : emptyForm); setPassportFile(null); setMobileNav(false) }
  const openRegistrationDetails = (type: RegistrationType, record: Registration, returnView?: View) => { setSelectedRegistration({ type, record }); setRegistrationReturnView(returnView || null); setView('registration-detail'); setMobileNav(false) }
  const openFlightManagement = (group: FlightGroup) => { setSelectedFlightGroup(group); setSelectedFlightType(group.type); setView('flight-manage') }
  const submit = async (event: FormEvent, photo?: File) => {
    event.preventDefault()
    const type = view.replace('new-', '') as RegistrationType
    const { places, phone, hotel, ...common } = form
    const payload = {
      ...common,
      ...(phone.trim() || editing ? { phone } : {}),
      ...(hotel.trim() || editing ? { hotel } : {}),
      ...(type === 'visitors' ? { places } : {}),
      moneyAmount: Number(form.moneyAmount)
    }
    const body: FormData | string = passportFile || photo ? new FormData() : JSON.stringify(payload)
    if (body instanceof FormData) {
      Object.entries(payload).forEach(([key, value]) => { if (typeof value !== 'object') body.append(key, String(value)) })
      if (photo) body.append('photo', photo)
      if (passportFile) body.append('passportScan', passportFile)
    }
    const response = await fetch(`${API}/${type}${editing ? `/${editing._id}` : ''}`, {
      method: editing ? 'PUT' : 'POST',
      headers: body instanceof FormData ? headers() : { ...headers(), 'Content-Type': 'application/json' },
      body
    })
    const savedRecord = await response.json().catch(() => ({}))
    if (response.ok) {
      setNotice(`${editing ? 'Record updated' : 'Registration saved'}${savedRecord.registrationNumber ? ` · ID #${savedRecord.registrationNumber}` : ''}.`)
      setEditing(null)
      setPassportFile(null)
      const returnView = formReturnView
      setView(returnView || type)
      setFormReturnView(null)
      const [, refreshedGroups] = await Promise.all([loadRecords(type), loadFlights()])
      if ((returnView === 'flight-manage' || registrationReturnView === 'flight-manage') && refreshedGroups) {
        const matchingGroup = refreshedGroups.find(group => group.type === type && group.goDate === form.goDate && group.backDate === form.backDate)
        setSelectedFlightGroup(matchingGroup || null)
        if (!matchingGroup && returnView === 'flight-manage') setView('flights')
      }
    } else {
      setNotice(savedRecord.message || 'Could not save this registration.')
    }
  }
  const remove = async (type: RegistrationType, id: string): Promise<boolean> => {
    if (!confirm('Move this registration to the Recycle Bin?')) return false
    const response = await fetch(`${API}/${type}/${id}`, { method: 'DELETE', headers: headers() })
    if (response.ok) {
      setRecords(current => current.filter(record => record._id !== id))
      setNotice('Record moved to the Recycle Bin.')
      const [, refreshedGroups] = await Promise.all([loadRecords(type), loadFlights()])
      if (view === 'flight-manage' && selectedFlightGroup && refreshedGroups) {
        const matchingGroup = refreshedGroups.find(group => group.type === selectedFlightGroup.type && group.goDate === selectedFlightGroup.goDate && group.backDate === selectedFlightGroup.backDate)
        setSelectedFlightGroup(matchingGroup || null)
        if (!matchingGroup) setView('flights')
      }
      return true
    } else {
      const data = await response.json().catch(() => ({}))
      setNotice(data.message || `Delete failed (${response.status}).`)
      return false
    }
  }
  const deleteFlightGroup = async (group: FlightGroup) => {
    const passengerCount = group.passengers.length
    if (!confirm(`Move all ${passengerCount} passenger registrations in this flight group to the Recycle Bin?`)) return

    let deletedCount = 0
    const errors: string[] = []
    for (const passenger of group.passengers) {
      try {
        const response = await fetch(`${API}/${group.type}/${passenger._id}`, { method: 'DELETE', headers: headers() })
        if (response.ok) {
          deletedCount += 1
        } else {
          const data = await response.json().catch(() => ({}))
          errors.push(data.message || `Delete failed (${response.status}).`)
        }
      } catch {
        errors.push('Could not reach the server.')
      }
    }

    if (deletedCount) {
      const deletedIds = new Set(group.passengers.map(passenger => passenger._id))
      setRecords(current => current.filter(record => !deletedIds.has(record._id)))
    }
    try {
      const refreshedGroups = await loadFlights()
      if (!refreshedGroups) errors.push('Flight groups could not be refreshed.')
      else if (view === 'flight-manage' && selectedFlightGroup) {
        const matchingGroup = refreshedGroups.find(candidate =>
          candidate.type === group.type && candidate.goDate === group.goDate && candidate.backDate === group.backDate
        )
        setSelectedFlightGroup(matchingGroup || null)
        if (!matchingGroup) setView('flights')
      }
    } catch {
      errors.push('Flight data could not be refreshed.')
    }

    if (errors.length) {
      setNotice(`Moved ${deletedCount} of ${passengerCount} registrations to the Recycle Bin. ${errors[0]}`)
    } else {
      setNotice(`${deletedCount} passenger registrations moved to the Recycle Bin.`)
    }
  }
  const deleteSelectedRegistration = async () => {
    if (!selectedRegistration) return
    const deleted = await remove(selectedRegistration.type, selectedRegistration.record._id)
    if (!deleted) return
    const returnView = registrationReturnView || selectedRegistration.type
    setRegistrationReturnView(null)
    setView(returnView === 'flight-manage' ? 'flights' : returnView)
  }
  const restore = async (id: string) => { const response = await fetch(`${API}/recycle-bin/${id}/restore`, { method: 'POST', headers: headers() }); if (response.ok) { setDeletedRecords(deletedRecords.filter(record => record._id !== id)); setNotice('Record restored.'); await loadFlights() } }
  const permanentlyDelete = async (id: string) => { if (!confirm('Permanently delete this record? This cannot be undone.')) return; const response = await fetch(`${API}/recycle-bin/${id}`, { method: 'DELETE', headers: headers() }); if (response.ok) { setDeletedRecords(deletedRecords.filter(record => record._id !== id)); setNotice('Record permanently deleted.') } else { const data = await response.json().catch(() => ({})); setNotice(data.message || `Delete failed (${response.status}).`) } }
  const submitUser = async (event: FormEvent) => { event.preventDefault(); const response = await fetch(`${API}/auth/register`, { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(userForm) }); const data = await response.json(); if (response.ok) { setNotice(`${userForm.branch === 'jidda' ? 'Jidda' : 'Hargeisa'} user created.`); setUserForm(emptyUser); setView('users'); await loadUsers() } else setNotice(data.message || 'Could not create user.') }
  const deleteUser = async (id: string) => { if (!confirm('Delete this user?')) return; const response = await fetch(`${API}/users/${id}`, { method: 'DELETE', headers: headers() }); if (response.ok) { setUsers(users.filter(user => user.id !== id)); setNotice('User deleted.') } else { const data = await response.json().catch(() => ({})); setNotice(data.message || `Delete failed (${response.status}).`) } }
  const openAccountForm = () => { setUserDetailsForm({ fullName: authUser?.fullName || '', email: authUser?.email || '', username: authUser?.username || '', password: '', confirmPassword: '' }); setView('edit-account') }
  const openUserEditForm = (user: AuthUser) => { setEditingUser(user); setUserDetailsForm({ fullName: user.fullName, email: user.email || '', username: user.username, password: '', confirmPassword: '' }); setView('edit-user') }
  const submitAccount = async (event: FormEvent) => {
    event.preventDefault()
    const response = await fetch(`${API}/manager/account`, { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(userDetailsForm) })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) { setNotice(data.message || 'Profile update failed.'); return }
    const nextUser = { ...authUser!, fullName: data.fullName, username: data.username, email: data.email }
    setAuthUser(nextUser)
    localStorage.setItem('cabiir-user', JSON.stringify(nextUser))
    setNotice('Profile details updated.')
    setView('overview')
  }
  const submitUserEdit = async (event: FormEvent) => {
    event.preventDefault()
    if (!editingUser) return
    const response = await fetch(`${API}/users/${editingUser.id}`, { method: 'PUT', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(userDetailsForm) })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) { setNotice(data.message || 'User update failed.'); return }
    const updatedUser = { ...editingUser, fullName: data.fullName, username: data.username, email: data.email }
    setUsers(users.map(user => user.id === updatedUser.id ? updatedUser : user))
    if (authUser?.id === updatedUser.id) {
      setAuthUser(updatedUser)
      localStorage.setItem('cabiir-user', JSON.stringify(updatedUser))
    }
    setEditingUser(null)
    setNotice('User details updated.')
    setView('users')
  }
  const openPasswordForm = (user: AuthUser) => { setEditingUser(user); setPasswordForm({ password: '', confirmPassword: '' }); setView('change-user-password') }
  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (!editingUser) return
    const response = await fetch(`${API}/users/${editingUser.id}/password`, { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(passwordForm) })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) { setNotice(data.message || 'Password update failed.'); return }
    setEditingUser(null)
    setPasswordForm({ password: '', confirmPassword: '' })
    setNotice('Password changed securely.')
    setView('users')
  }
  const uploadProfile = async (file?: File) => { if (!file) return; const body = new FormData(); body.append('profile', file); const response = await fetch(`${API}/manager/profile`, { method: 'PUT', headers: headers(), body }); if (response.ok) { setProfile(URL.createObjectURL(file)); await uploadLogo(file); setNotice('Profile and dashboard logo updated.') } }
  const uploadLogo = async (file?: File) => { if (!file) return; const body = new FormData(); body.append('logo', file); const response = await fetch(`${API}/manager/logo`, { method: 'PUT', headers: headers(), body }); if (response.ok) { setLogo(URL.createObjectURL(file)); setNotice('Dashboard logo updated.') } }
  const loadPassport = async (type: RegistrationType, id: string, scan: PassportScan) => {
    const response = await fetch(`${API}/${type}/${id}/passport-scan`, { headers: headers(), cache: 'no-store' })
    if (!response.ok) throw new Error('Scan unavailable')
    const blob = await response.blob()
    if (!blob.size || !['application/pdf', 'image/jpeg', 'image/png'].includes(scan.mimetype)) throw new Error('Invalid scan')
    return new File([blob], scan.originalName, { type: scan.mimetype })
  }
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
  const login = async (username: string, password: string) => {
    const body = JSON.stringify({ username, password })
    for (const delay of loginRetryDelays) {
      if (delay) await new Promise(resolve => window.setTimeout(resolve, delay))
      const response = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body,
      }).catch(() => null)
      if (!response || [502, 503, 504].includes(response.status)) continue

      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to sign in.')
      if (!data?.token || !data.user) throw new Error('The server returned an invalid login response.')
      localStorage.setItem('cabiir-token', data.token)
      localStorage.setItem('cabiir-user', JSON.stringify(data.user))
      setAuthUser(data.user)
      setView('overview')
      return
    }
    throw new Error('The server is temporarily unavailable. Please try again shortly.')
  }
  if (!authUser) return authScreen === 'welcome' ? <Welcome onLogin={() => setAuthScreen('login')} /> : <Login onLogin={login} onBack={() => setAuthScreen('welcome')} />
  const navItems = ['cumrah', 'hajj', 'visitors'] as RegistrationType[]
  const registrationListType: RegistrationType | null = view === 'cumrah' || view === 'hajj' || view === 'visitors' ? view : view === 'registration-detail' ? selectedRegistration?.type || null : null
  return <div className={`app ${dashboard}`}>
    <aside className={mobileNav ? 'sidebar open' : 'sidebar'}>
      <div className="manager"><img src={profile || `https://ui-avatars.com/api/?name=${encodeURIComponent(authUser.fullName)}&background=ec5f0a&color=20130c`} alt={authUser.fullName} /><div><button className="manager-account-button" onClick={openAccountForm}>{authUser.fullName}</button>{authUser.role === 'superadmin' && <small>Super Admin</small>}</div>{dashboard === 'hargeisa' && <label className="upload">Edit<input type="file" accept="image/*" onChange={event => uploadProfile(event.target.files?.[0])} /></label>}<button className="close-nav" aria-label="Close navigation" onClick={() => setMobileNav(false)}>×</button></div>
      <nav aria-label="Workspace">
        <button className={view === 'overview' ? 'active' : ''} onClick={() => { setView('overview'); setMobileNav(false) }}><SidebarIcon name="overview" />Overview</button>
        {navItems.map(item => <button key={item} className={view === item || view === `new-${item}` || registrationListType === item ? 'active' : ''} onClick={() => { setView(item); setMobileNav(false) }}><SidebarIcon name={item} />{labels[item]} Registrations</button>)}
        <button className={view === 'flights' || view === 'flight-manage' ? 'active' : ''} onClick={() => { setView('flights'); setMobileNav(false) }}><span className="sidebar-icon sidebar-flight-icon" aria-hidden="true">✈</span>Flights</button>
        <button className={view === 'reports' ? 'active' : ''} onClick={() => { setView('reports'); setMobileNav(false) }}><SidebarIcon name="reports" />Report</button>
        {authUser.role === 'superadmin' && <button className={view === 'users' ? 'active' : ''} onClick={() => { setView('users'); setMobileNav(false) }}><SidebarIcon name="users" />Users</button>}
      </nav>
      <div className="sidebar-footer"><button className={view === 'recycle' ? 'active' : ''} onClick={() => { setView('recycle'); setMobileNav(false) }}><SidebarIcon name="recycle" />Recycle Bin</button><button onClick={logout}><SidebarIcon name="logout" />Log out</button><small><img className="sidebar-footer-logo" src={logo || BRAND_LOGO} alt="" />© 2026 RIHLA Travel Agency</small></div>
    </aside>
    <main key={view}>
      <header><button className="mobile-toggle" onClick={() => setMobileNav(true)}>☰</button><div><div className="crumb">{authUser.role === 'superadmin' ? 'Admin dashboard · Hargeisa' : dashboard}</div><h1>{view === 'reports' ? 'Report' : view === 'overview' ? `${authUser.fullName}, welcome back` : view === 'registration-detail' ? `${labels[selectedRegistration?.type || 'cumrah']} Registration Details` : view === 'flight-manage' ? `${labels[selectedFlightGroup?.type || 'cumrah']} Flight Group` : view === 'flights' ? 'Flights' : view === 'recycle' ? 'Recycle Bin' : view === 'users' ? 'Created users' : view === 'new-user' ? 'Create user' : view === 'edit-user' ? 'Update user' : view === 'edit-account' ? 'Update profile' : view === 'change-user-password' ? 'Change password' : view.startsWith('new-') ? `${editing ? 'Edit' : 'Register'} ${labels[view.replace('new-', '') as RegistrationType]}` : `${labels[view as RegistrationType]} Registrations`}</h1></div><div className="header-actions"><span className="date">{new Date().toLocaleDateString()}</span></div></header>
      {notice && <div className="notice">{notice}<button onClick={() => setNotice('')}>×</button></div>}
      {view === 'overview' ? <Dashboard onSignIn={logout} />
        : view === 'reports' ? <Reports />
        : view === 'flights' ? null
          : view === 'recycle' ? <RecycleBin records={deletedRecords} restore={restore} permanentlyDelete={permanentlyDelete} />
            : view === 'users' ? <UsersTable users={users} deleteUser={deleteUser} onEdit={openUserEditForm} onPasswordChange={openPasswordForm} />
              : view === 'new-user' ? <UserForm form={userForm} setForm={setUserForm} submit={submitUser} />
                : view === 'edit-user' && editingUser ? <UserDetailsFormPage title="Update user details" form={userDetailsForm} setForm={setUserDetailsForm} submit={submitUserEdit} onCancel={() => { setEditingUser(null); setView('users') }} allowPasswordChange />
                  : view === 'edit-account' ? <UserDetailsFormPage title="Update your profile" form={userDetailsForm} setForm={setUserDetailsForm} submit={submitAccount} onCancel={() => setView('overview')} />
                    : view === 'change-user-password' && editingUser ? <PasswordFormPage user={editingUser} form={passwordForm} setForm={setPasswordForm} submit={submitPassword} onCancel={() => { setEditingUser(null); setView('users') }} />
                : view.startsWith('new-') ? <RegistrationForm key={editing?._id || view} type={view.replace('new-', '') as RegistrationType} form={form} setForm={setForm} submit={submit} editing={editing} passportFile={passportFile} setPassportFile={setPassportFile} downloadPassport={downloadPassport} onCancel={() => { setEditing(null); setPassportFile(null); setView(formReturnView || (editing ? (view.replace('new-', '') as RegistrationType) : 'overview')); setFormReturnView(null) }} />
                  : null}
      {registrationListType && <div hidden={view === 'registration-detail'}><RegistrationTable key={registrationListType} type={registrationListType} records={records} openForm={openForm} openDetails={openRegistrationDetails} remove={remove} dashboard={dashboard} /></div>}
      {view === 'registration-detail' && selectedRegistration && <RegistrationDetailsPage type={selectedRegistration.type} record={records.find(record => record._id === selectedRegistration.record._id) || selectedRegistration.record} onBack={() => { const returnView = registrationReturnView || selectedRegistration.type; setView(returnView === 'flight-manage' && !selectedFlightGroup ? 'flights' : returnView); setRegistrationReturnView(null) }} backLabel={registrationReturnView === 'flight-manage' ? 'flight groups' : `${labels[selectedRegistration.type]} registrations`} onUpdate={() => openForm(selectedRegistration.type, records.find(record => record._id === selectedRegistration.record._id) || selectedRegistration.record, 'registration-detail')} onDelete={deleteSelectedRegistration} downloadPassport={downloadPassport} viewPassport={viewPassport} loadPassport={loadPassport} />}
      {view === 'flight-manage' && selectedFlightGroup && <FlightManagementPage group={selectedFlightGroup} onBack={() => setView('flights')} openForm={(type, record) => openForm(type, record, 'flight-manage')} openDetails={(type, record) => openRegistrationDetails(type, record, 'flight-manage')} remove={remove} dashboard={dashboard} onDeleteGroup={deleteFlightGroup} />}
      {view === 'flights' && <FlightsSection groups={flightGroups} activeType={selectedFlightType} setActiveType={setSelectedFlightType} openGroup={openFlightManagement} />}
    </main>
  </div>
}

type SidebarIconName = 'reports' | 'overview' | RegistrationType | 'users' | 'recycle' | 'logout'
function SidebarIcon({ name }: { name: SidebarIconName }) {
  const paths: Record<SidebarIconName, string[]> = {
    reports: ['M4 3v18h17', 'M9 16v-5', 'M14 16V5', 'M19 16V8'],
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
  const services = [
    { icon: '🎟️', title: 'Fiisaha', detail: 'Diyaarinta fiisaha safarka.' },
    { icon: '✈️', title: 'Tigidhada diyaaradda', detail: 'Tigidhada tagista iyo soo noqoshada.' },
    { icon: '🏨', title: 'Hoteellada', detail: 'Hoyga Maka iyo Madiina.' },
    { icon: '🚌', title: 'Gaadiidka', detail: 'Gaadiidka inta safarku socdo.' },
    { icon: '🕌', title: 'Booqashooyinka', detail: 'Booqashada goobaha taariikhiga ah.' },
    { icon: '✨', title: 'Hagidda culimada', detail: 'Culimo ku weheliya inta aad gudanayso Cumrada.' },
  ]

  return (
    <div className="landing" lang="so" id="home">
      <header className="landing-header">
        <a className="landing-brand" href="#home">
          <img src={BRAND_LOGO} alt="" />
          <span><strong>RIHLA</strong><small>Travel Agency</small></span>
        </a>
        <nav aria-label="Bogga hore">
          <a href="#services">Adeegyada</a>
          <a href="#contact">Xidhiidh</a>
          <button type="button" onClick={onLogin}>Login <span aria-hidden="true">↗</span></button>
        </nav>
      </header>
      <main className="landing-main">
        <section className="landing-hero" id="about" aria-labelledby="landing-title">          <div className="hero-copy">            <div className="landing-kicker">Xajka · Cumrada · Dalxiiska</div>            <h1 id="landing-title">Safarkaaga halkan ayuu <em>ka bilaabmaa.</em></h1>            <p>RIHLA waxay kuu fududaysaa safarrada Xajka iyo Cumrada, dalxiisyada iyo socdaallada kale. Waxaan kaa caawinnaa fiisaha, tigidhada, hoyga iyo gaadiidka.</p>            <div className="landing-hero-actions">              <a href="#services">Eeg adeegyada <span aria-hidden="true">↓</span></a>              <a href="tel:0633803333">Nala soo xidhiidh <span aria-hidden="true">↗</span></a>            </div>          </div>          <div className="landing-logo-panel">
            <img src={BRAND_LOGO} alt="Astaanta RIHLA Travel Agency" />
          </div>
        </section>        <section className="landing-services" id="services" aria-labelledby="landing-services-title">          <div className="landing-services-heading">            <h2 id="landing-services-title">Adeegyada Cumrada</h2>            <p lang="ar" dir="rtl">شركة رحلة الحج والعمرة</p>          </div>          <ul className="landing-service-list">            {services.map(service => <li key={service.title}>              <span aria-hidden="true">{service.icon}</span>              <div><h3>{service.title}</h3><p>{service.detail}</p></div>            </li>)}          </ul>        </section>        <figure className="landing-hajj-photo">
          <img src="/landing-kaaba-hajj-4k.jpg" alt="Kacbada iyo dadka Xajka gudanaya ee Masjidka Xaramka" width={3840} height={2693} loading="lazy" decoding="async" />
          <figcaption>Masjidka Xaramka <span>Maka, Sucuudiga</span></figcaption>
        </figure>
        <section className="landing-contact" id="contact" aria-labelledby="landing-contact-title">          <div>            <h2 id="landing-contact-title">Nala soo xidhiidh</h2>            <p>Xafiiska RIHLA wuxuu ku yaallaa galbeedka Masjid Cali Matan.</p>          </div>          <a href="tel:0633803333"><span aria-hidden="true">☎</span> 063-3803333</a>        </section>
      </main>
      <footer className="landing-footer">
        <span>© {new Date().getFullYear()} RIHLA Travel Agency</span>
        <span>Sawirka Kacbada · <a href="https://commons.wikimedia.org/wiki/File:The_Kaaba_during_Hajj_-_edited.jpg" target="_blank" rel="noreferrer">Adli Wahid, tafatiray Basile Morin</a>
          {' · '}<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></span>
      </footer>
    </div>
  )
}
function Login({ onLogin, onBack }: { onLogin: (username: string, password: string) => Promise<void>; onBack: () => void }) {
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [showPassword, setShowPassword] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [forgotPassword, setForgotPassword] = useState(false); const [resetIdentifier, setResetIdentifier] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const submitLogin = async (event: FormEvent) => {
    event.preventDefault()
    if (signingIn) return
    setSigningIn(true)
    setError('')
    try {
      await onLogin(username, password)
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in.')
    } finally {
      setSigningIn(false)
    }
  }
  const submitForgotPassword = async (event: FormEvent) => { event.preventDefault(); setError(''); try { const response = await fetch(`${API}/auth/forgot-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: resetIdentifier }) }); const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Unable to reset password.'); setNotice(data.message); setForgotPassword(false); setResetIdentifier('') } catch (resetError) { setError(resetError instanceof Error ? resetError.message : 'Unable to send reset request.') } }
  return <div className="auth-page"><button className="auth-back" disabled={signingIn} onClick={onBack}>← Back to welcome</button><div className="auth-card"><div className="auth-logo"><img src={BRAND_LOGO} alt="RIHLA Travel Agency" /></div><span className="eyebrow">{forgotPassword ? 'Password recovery' : 'Secure workspace access'}</span><h1>{forgotPassword ? 'Forgot password' : 'Welcome back'}</h1><p>{forgotPassword ? 'Enter your username or email and we will guide the reset request.' : 'Sign in to your assigned travel operations dashboard.'}</p>{error && <div className="auth-error">{error}</div>}{notice && <div className="auth-success">{notice}</div>}{forgotPassword ? <form onSubmit={submitForgotPassword}><label><span>Username or email</span><input required value={resetIdentifier} onChange={event => setResetIdentifier(event.target.value)} /></label><button className="primary auth-submit" type="submit">Send reset request <span>→</span></button><button className="auth-switch" type="button" onClick={() => { setForgotPassword(false); setError('') }}>Back to login</button></form> : <form onSubmit={submitLogin} aria-busy={signingIn}><label><span>Username</span><input required autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} /></label><label><span>Password</span><div className="password-input"><input required type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showPassword && <path d="m4 4 16 16" />}</svg></button></div></label><button className="primary auth-submit" type="submit" disabled={signingIn}>{signingIn ? 'Connecting…' : 'Login'} <span>→</span></button></form>}{!forgotPassword && <button className="auth-switch" type="button" disabled={signingIn} onClick={() => { setForgotPassword(true); setError('') }}>Forgot password?</button>}</div></div>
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
const reportPeriods = { 1: 'Monthly', 6: '6 Months', 12: 'Yearly' }
type Duration = keyof typeof reportPeriods
type ReportData = Omit<Stats, 'monthly'> & {
  period: string
  months: Duration
  monthly: Array<{ month: string; count: number; paidCount: number; money: number; paid: number }>
}

function reportMonth(period: string, offset: number) {
  const date = new Date(period + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}
function monthLabel(period: string) {
  return new Date(period + '-01T00:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function Reports() {
  const now = new Date()
  const current = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  const [duration, setDuration] = useState<Duration>(1)
  const [month, setMonth] = useState(current)
  const [start, setStart] = useState(() => reportMonth(current, -5))
  const [year, setYear] = useState(current.slice(0,4))
  const [revision, refresh] = useState(0)
  const period = duration === 12 ? year + '-01' : duration === 6 ? start : month
  const valid = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period) && !(duration === 6 && period > '9999-07')
  return <section className="content insights report-page">
    <div className="report-tools">
      <div className="report-periods" role="group" aria-label="Report period">
        {([1,6,12] as const).map(n => <button key={n} aria-pressed={duration === n} onClick={() => setDuration(n)}>{reportPeriods[n]}</button>)}
      </div>
      {duration === 12
        ? <label>Year <input type="number" min="1000" max="9999" value={year} onChange={e => setYear(e.target.value)}/></label>
        : <label>{duration === 6 ? 'Start month' : 'Month'} <input type="month" value={period} required
            onChange={e => (duration === 6 ? setStart : setMonth)(e.target.value)}/></label>}
      <button className="secondary" onClick={() => refresh(n => n + 1)}>Refresh</button>
    </div>
    {valid ? <ReportSummary key={[period,duration,revision].join('-')} period={period} duration={duration}/>
      : <p role="status">Select a valid report period.</p>}
  </section>
}

function ReportSummary({ period, duration }: { period: string; duration: Duration }) {
  const [data, setData] = useState<ReportData>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const response = await fetch(API + '/overview?month=' + period + '&months=' + duration, {
        headers: { Authorization: 'Bearer ' + localStorage.getItem('cabiir-token') },
        signal: controller.signal, cache: 'no-store'
      })
      if (!response.ok) throw new Error()
      const result = await response.json()
      if (result.period !== period || result.months !== duration) throw new Error()
      if (!controller.signal.aborted) setData(result)
    }
    load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [period, duration])
  if (failed) return <article role="alert">Could not load the report. Select Refresh to retry.</article>
  if (!data) return <article role="status">Loading report…</article>

  const title = duration === 12 ? period.slice(0,4) : duration === 6 ? monthLabel(period) + ' – ' + monthLabel(reportMonth(period, 5)) : monthLabel(period)
  const paidCount = data.byType.reduce((sum, row) => sum + row.paidCount, 0)
  const rows = data.byType.map(row => ({
    name: labels[row.type], count: row.count, paidCount: row.paidCount, money: row.money, paid: row.paid
  }))
  rows.push({ name: 'Total', count: data.total, paidCount, money: data.totalMoney, paid: data.totalPaid })
  const columns = ['Service','Registrations','Paid','Unpaid','Amount (USD)','Collected (USD)','Due (USD)']
  const values = rows.map(row => [row.name, row.count, row.paidCount, row.count - row.paidCount,
    row.money.toFixed(2), row.paid.toFixed(2), (row.money - row.paid).toFixed(2)])
  const monthlyValues = Array.from({ length: duration }, (_, i) => {
    const month = reportMonth(period, i)
    const row = data.monthly.find(item => item.month === month)
    const { count, paidCount, money, paid } = row || { count: 0, paidCount: 0, money: 0, paid: 0 }
    return [monthLabel(month), count, paidCount, count - paidCount, money.toFixed(2), paid.toFixed(2), (money - paid).toFixed(2)]
  })
  function breakdown(label: string, entries: (number | string)[][]) {
    return <div className="report-scroll">
      <table aria-label={label + ' breakdown for ' + title}>
        <thead><tr>{[label,...columns.slice(1)].map(col => <th key={col} scope="col">{col}</th>)}</tr></thead>
        <tbody>{entries.map(([name,...cells]) => <tr key={name}>
          <th scope="row">{name}</th>
          {cells.map((cell,i) => <td key={columns[i+1]} data-label={columns[i+1]}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  }
  function exportCsv() {
    const lines = [['Period', ...columns], ...values.map(row => [title, ...row])]
    if (duration > 1) lines.push([], ['Month', ...columns.slice(1)], ...monthlyValues)
    const csv = lines.map(row => row.join(',')).join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    link.download = 'RIHLA-report-' + period + '-' + duration + 'm.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return <article className="report-sheet">
    <div className="report-heading">
      <div><span className="eyebrow">RIHLA Travel Agency · {reportPeriods[duration]} report</span><h2>{title}</h2></div>
      <div className="report-tools">
        <button className="secondary" onClick={exportCsv}>Download CSV</button>
        <button className="primary" onClick={() => window.print()}>Print / Save PDF</button>
      </div>
    </div>
    <p>All branches · Based on registration date and current payment status.</p>
    {!data.total && <p role="status">No registrations for this period.</p>}
    <div className="report-stats">
      <div>Registrations<strong>{data.total}</strong></div>
      <div>Total amount<strong>{formatMetric(data.totalMoney,true)}</strong></div>
      <div>Collected<strong>{formatMetric(data.totalPaid,true)}</strong></div>
      <div>Outstanding<strong>{formatMetric(data.totalUnpaid,true)}</strong></div>
    </div>
    {breakdown('Service', values)}
    {duration > 1 && breakdown('Month', [...monthlyValues, values[values.length - 1]])}
    <p>Paid and unpaid counts refer to registrations. Amounts reflect their latest status, regardless of when payment was received.</p>
  </article>
}

function formatMetric(n: number, money: boolean) {
  return (money ? '$' : '') + n.toLocaleString('en-US', { maximumFractionDigits: money ? 2 : 0 })
}

function CountUp({ value, money = false }: { value: number; money?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = performance.now()
    let frame: number
    function tick(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 1250))
      node!.textContent = formatMetric(value * (1 - (1 - t) ** 3), money)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    tick(start)
    return () => cancelAnimationFrame(frame)
  }, [value, money])
  return <strong ref={ref} aria-label={formatMetric(value, money)}>{formatMetric(value, money)}</strong>
}

function ActivityChart({ monthly = [] }: Pick<Stats, 'monthly'>) {
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const years = [...new Set([String(new Date().getFullYear()), ...monthly.map(row => row.month.slice(0, 4))])].sort().reverse()
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').map((label, i) => {
    const row = monthly.find(r => r.month === year + '-' + String(i + 1).padStart(2, '0'))
    return { label, count: row?.count || 0, paid: row?.paidCount || 0 }
  })
  const max = Math.ceil(Math.max(1, ...months.map(m => m.count)) / 4) * 4
  const points = months.map((m, i) => [i * 50 + 25, 180 - m.paid / max * 176])
  const line = points.map(([x,y], i) => i ? `C${x-25} ${points[i-1][1]} ${x-25} ${y} ${x} ${y}` : `M${x} ${y}`).join(' ')
  return <article className="activity">
    <div className="activity-head"><h3>Registration activity</h3>
      <select aria-label="Registration year" value={year} onChange={e => setYear(e.target.value)}>
        {years.map(y => <option key={y}>{y}</option>)}
      </select>
    </div>
    <div className="series"><span>Registrations</span><span>Paid registrations</span></div>
    <div className="plot" key={year + JSON.stringify(months)}>
      {[4,3,2,1,0].map(i => <div key={i} className="gridline" style={{bottom: i*25+'%'}}><small>{max*i/4}</small></div>)}
      {months.map((m,i) => <div key={m.label} className="column" tabIndex={0} aria-label={`${m.label} · ${m.count} registrations · ${m.paid} paid`}>
        <div style={{height: m.count/max*100+'%', animationDelay: 180+i*55+'ms'}}/>
        <small>{m.label}</small>
      </div>)}
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
        <path d={line} pathLength="1" stroke="#16776d" strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none"/>
      </svg>
    </div>
  </article>
}

type PaymentFilter = { status: 'paid' | 'unpaid'; type?: RegistrationType }
type PaymentRow = Pick<Registration, '_id' | 'registrationNumber' | 'fullName' | 'phone' | 'date' | 'moneyAmount'> & { type: RegistrationType }

function useDashboardData<T>(path: string) {
  const [result, setResult] = useState<{ data?: T; failed?: boolean; sessionExpired?: boolean }>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      for (const delay of [0, 1000, 2500, 5000]) {
        if (delay) await new Promise(resolve => window.setTimeout(resolve, delay))
        if (signal.aborted) return
        const response = await fetch(API + path, {
          headers: { Authorization: 'Bearer ' + localStorage.getItem('cabiir-token') },
          signal, cache: 'no-store'
        }).catch(() => null)
        if (signal.aborted) return
        if (!response || [502, 503, 504].includes(response.status)) continue
        if (response.status === 401) {
          setResult({ sessionExpired: true })
          return
        }
        if (!response.ok) break
        const data = await response.json()
        if (!signal.aborted) setResult({ data })
        return
      }
      if (!signal.aborted) setResult({ failed: true })
    }
    load().catch(() => { if (!signal.aborted) setResult({ failed: true }) })
    return () => controller.abort()
  }, [path, attempt])
  return { ...result, retry: () => { setResult({}); setAttempt(n => n + 1) } }
}

function Dashboard({ onSignIn }: { onSignIn: () => void }) {
  const { data, failed, sessionExpired, retry } = useDashboardData<Stats>('/overview')
  if (sessionExpired) return <section className="content insights"><article role="alert">Your session has expired. <button className="secondary" onClick={onSignIn}>Sign in again</button></article></section>
  if (failed) return <section className="content insights"><article role="alert">Could not load dashboard data. <button className="secondary" onClick={retry}>Retry</button></article></section>
  if (data) return <Overview stats={data}/>
  return <section className="content insights dashboard-loading" role="status" aria-label="Loading dashboard" aria-busy="true">
    <div className="metrics">{[1,2,3,4].map(i => <article key={i}><i/><i/><i/></article>)}</div>
    <div className="graphs"><article><i/><i/></article><article><i/><i/></article></div>
    <article><i/><i/></article>
  </section>
}

function PaymentList({ filter, dismiss }: { filter: PaymentFilter; dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const params = new URLSearchParams({ status: filter.status })
  if (filter.type) params.set('type', filter.type)
  const { data, failed, sessionExpired, retry } = useDashboardData<PaymentRow[]>('/overview/registrations?' + params)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const status = filter.status === 'paid' ? 'Paid' : 'Unpaid'
  const search = query.trim().toLowerCase()
  const matches = data?.filter(row => [row.fullName, row.phone, row.registrationNumber, labels[row.type]]
    .some(value => String(value ?? '').toLowerCase().includes(search)))
  return <dialog ref={dialog} className="payment-list" aria-labelledby="payment-title" onCancel={dismiss}
    onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
    <div className="payment-body">
      <div className="activity-head">
        <div><span className="eyebrow">{filter.type ? labels[filter.type] : 'All services'}</span>
          <h2 id="payment-title">{status} registrations {data && <small>({data.length})</small>}</h2>
        </div>
        <button className="secondary" onClick={dismiss} aria-label="Close list">×</button>
      </div>
      {sessionExpired ? <p role="alert">Your session has expired. Sign in again to view registrations.</p>
        : failed ? <p role="alert">Could not load registrations. <button className="secondary" onClick={retry}>Retry</button></p>
        : !matches ? <div role="status" aria-label="Loading registrations" className="dashboard-loading"><i/><i/><i/></div>
        : <>
          <input type="search" placeholder="Search name, phone, ID or service" aria-label="Search registrations" value={query} onChange={e => setQuery(e.target.value)}/>
          {matches.length === 0 && <p role="status">{search ? 'No matches found.' : 'No ' + filter.status + ' registrations.'}</p>}
          <ul>{matches.map(row => <li key={row._id}>
            <div><b>{row.fullName}</b><small>{labels[row.type]} · #{row.registrationNumber ?? '—'} · {row.date}</small>
              {row.phone && <small>{row.phone}</small>}</div>
            <div><b>{formatMetric(row.moneyAmount, true)}</b><small>{status}</small></div>
          </li>)}</ul>
        </>}
    </div>
  </dialog>
}

function PaymentCounts({ total, paid, type, open }: { total: number; paid: number; type?: RegistrationType; open: (filter: PaymentFilter) => void }) {
  const service = type ? labels[type] : 'all services'
  return <div className="payment-counts">
    <button aria-haspopup="dialog" aria-label={'Paid ' + paid + ', ' + service} onClick={() => open({ status: 'paid', type })}>Paid <b>{paid.toLocaleString()}</b></button>
    <button aria-haspopup="dialog" aria-label={'Unpaid ' + (total-paid) + ', ' + service} onClick={() => open({ status: 'unpaid', type })}>Unpaid <b>{(total - paid).toLocaleString()}</b></button>
  </div>
}

function Overview({ stats }: { stats: Stats }) {
  const [filter, setFilter] = useState<PaymentFilter | null>(null)
  const paidCount = stats.byType.reduce((sum, row) => sum + row.paidCount, 0)
  const ratio = stats.totalMoney ? stats.totalPaid / stats.totalMoney : 0
  const types = ['cumrah','hajj','visitors'] as const
  return <section className="content insights">
    <div className="metrics">
      <article><h3>Total amount <span>$</span></h3><CountUp value={stats.totalMoney} money/><small>All registrations</small>
        <PaymentCounts open={setFilter} total={stats.total} paid={paidCount}/>
      </article>
      {types.map(type => {
        const data = stats.byType.find(item => item.type === type)
        return <article key={type}><h3>{labels[type]} <SidebarIcon name={type}/></h3>
          <CountUp value={data?.count || 0}/><small>Registrations</small>
          <PaymentCounts open={setFilter} type={type} total={data?.count ?? 0} paid={data?.paidCount ?? 0}/>
        </article>
      })}
    </div>
    <div className="graphs">
      <ActivityChart monthly={stats.monthly}/>
      <article className="collections"><h3>Payment progress</h3>
        <div className="meter" key={ratio}>
          <svg viewBox="0 0 220 113" aria-hidden="true">
            {Array.from({length: 40}, (_,i) => <rect key={i} x="107.4" y="6" width="5.2" height="26" rx="2.6"
              transform={`rotate(${-88+i*176/39} 110 110)`} fill={i < Math.round(ratio*40) ? 'var(--brand)' : '#e4ded9'}
              style={{animationDelay: 200+i*24+'ms'}}/>)}
          </svg>
          <strong>{(ratio*100).toFixed(1)}%</strong>
        </div>
        <small>Amount collected</small>
        <div className="balances">
          <button aria-haspopup="dialog" onClick={() => setFilter({ status: 'paid' })}>Paid<CountUp money value={stats.totalPaid}/></button>
          <button aria-haspopup="dialog" onClick={() => setFilter({ status: 'unpaid' })}>Unpaid<CountUp money value={stats.totalUnpaid}/></button>
        </div>
      </article>
    </div>
    {filter && <PaymentList filter={filter} dismiss={() => setFilter(null)}/>}
    <DonutChart title="Registration distribution" centerValue={stats.total.toLocaleString()} centerLabel="registrations"
      items={types.map((type,i) => ({label: labels[type], value: stats.byType.find(row => row.type === type)?.count || 0, color: ['var(--brand)','#227c71','#b34400'][i]}))}/>
  </section>
}

function TravelerPhoto({ type, record, file, fallback }: { type: RegistrationType; record: Registration | null; file?: File; fallback: string }) {
  const [preview, setPreview] = useState<{ key: File | string; url: string }>()
  const key = file || record?.photo?.filename || ''
  const id = record?.photo?.filename ? record._id : ''
  useEffect(() => {
    let source = ''
    const controller = new AbortController()
    const show = (blob: Blob) => {
      if (controller.signal.aborted) return
      source = URL.createObjectURL(blob)
      setPreview({ key, url: source })
    }
    if (file) show(file)
    else if (id) {
      fetch(`${API}/${type}/${id}/photo`, {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${localStorage.getItem('cabiir-token')}` }
      }).then(async response => {
        if (response.ok) show(await response.blob())
      }).catch(() => { /* Keep the initials when the photo is unavailable. */ })
    }
    return () => {
      controller.abort()
      if (source) URL.revokeObjectURL(source)
    }
  }, [file, id, type, key])
  return preview?.key === key ? <img className="traveler-photo" src={preview.url} alt="Traveler" /> : fallback
}

function PhotoPicker({ type, record, file, setFile }: { type: RegistrationType; record: Registration | null; file?: File; setFile: (file?: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  return <div className="photo-picker">
    <span className="photo-preview">
      <TravelerPhoto type={type} record={record} file={file} fallback="" />
      <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M3 7h4l2-3h6l2 3h4v13H3z" strokeLinejoin="round"/><circle cx="12" cy="13" r="4"/>
      </svg>
    </span>
    <div><strong>Traveler photo <i>Optional</i></strong>
      <small aria-live="polite">{error || file?.name || 'JPG or PNG · Up to 5 MB'}</small>
    </div>
    <label className="photo-button">{file || record?.photo?.filename ? 'Change photo' : 'Upload photo'}
      <input ref={inputRef} type="file" accept="image/jpeg,image/png" onChange={event => {
        const input = event.currentTarget
        const chosen = input.files?.[0]
        if (chosen && (chosen.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(chosen.type))) {
          input.value = ''
          setFile(undefined)
          setError('Choose a JPG or PNG up to 5 MB.')
          return
        }
        setError('')
        setFile(chosen)
      }} />
    </label>
    <CameraCapture subject="Traveler photo" filename="traveler-photo.jpg" facingMode="user" onCapture={photo => {
      if (inputRef.current) inputRef.current.value = ''
      setError('')
      setFile(photo)
    }} />
    {file && <button type="button" className="clear-photo" onClick={() => {
      if (inputRef.current) inputRef.current.value = ''
      setFile(undefined)
    }}>Cancel selection</button>}
  </div>
}

function ShareScan({ file, load }: { file?: File; load?: () => Promise<File> }) {
  const [prepared, setPrepared] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const scan = file || prepared

  async function share() {
    setBusy(true)
    setMessage('')
    try {
      if (!navigator.share || !navigator.canShare) {
        setMessage('Download the scan and attach it in WhatsApp or another app.')
        return
      }
      const selected = scan || await load?.()
      if (!selected) throw new Error('Missing scan')
      const payload = { files: [selected] }
      if (!navigator.canShare(payload)) {
        setMessage('Download the scan and attach it in WhatsApp or another app.')
        return
      }
      // A network request can exhaust the browser’s user activation.
      if (!scan && navigator.userActivation && !navigator.userActivation.isActive) {
        setPrepared(selected)
        setMessage('Scan ready. Tap Share again to choose an app.')
        return
      }
      await navigator.share(payload)
      setPrepared(undefined)
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      setMessage('Could not share. Download the scan and attach it in your app.')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    if (!file) return
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  return <>
    <button type="button" className="action" onClick={share} disabled={busy}>
      {busy ? 'Please wait…' : 'Share'}
    </button>
    {file && <button type="button" className="action" onClick={download}>Download</button>}
    {message && <small role="status">{message}</small>}
  </>
}

function RegistrationForm({ type, form, setForm, submit, editing, passportFile, setPassportFile, downloadPassport, onCancel }: { type: RegistrationType; form: typeof emptyForm; setForm: (form: typeof emptyForm) => void; submit: (event: FormEvent, photo?: File) => void; editing: Registration | null; passportFile: File | null; setPassportFile: (file: File | null) => void; downloadPassport: (type: RegistrationType, id: string, name: string) => void; onCancel: () => void }) {
  const [photo, setPhoto] = useState<File>()
  const passportInput = useRef<HTMLInputElement>(null)
  const field = (name: Exclude<keyof typeof emptyForm, 'paid'>, label: string, required = true, inputType = 'text') => (
    <label>
      <span>{label}{!required && <i>Optional · leave blank if unavailable</i>}</span>
      <input required={required && name !== 'phone'} min={inputType === 'number' ? 0 : undefined} type={inputType} value={form[name]} onChange={event => setForm({ ...form, [name]: event.target.value })} />
    </label>
  )
  return (
    <section className="content form-page">
      <form onSubmit={event => submit(event, photo)}>
        <div className="form-heading">
          <div><span className="eyebrow">Registration details</span><h2>{editing ? 'Update details' : `New ${labels[type]} registration`}</h2><p>Required fields keep each journey ready for the team.</p></div>
          <span className="form-badge">{labels[type]}</span>
        </div>
        <PhotoPicker type={type} record={editing} file={photo} setFile={setPhoto} />
        <div className="form-grid">
          <label className="registration-number-field">
            <span>ID number <i>{editing ? 'System assigned' : 'Assigned automatically on save'}</i></span>
            <input readOnly value={editing?.registrationNumber ?? 'Assigned on save'} />
          </label>
          {field('fullName', 'Full name')}
          {field('phone', 'Phone number', false, 'tel')}
          {field('passportNumber', 'Passport number')}
          {field('date', 'Registration date', true, 'date')}
          {field('goDate', 'Go date', true, 'date')}
          {field('backDate', 'Back date', true, 'date')}
          {type === 'visitors' && field('places', 'Places to visit')}
          {field('hotel', 'Hotel', false)}
          {field('reference', 'Reference')}
          {field('moneyAmount', 'Money amount (USD)', true, 'number')}
          <label className={`payment-status-control ${form.paid ? 'paid' : 'unpaid'}`}>
            <span>Payment status</span>
            <span className="payment-status-toggle">
              <input className="paid-checkbox" type="checkbox" checked={form.paid} aria-label="Mark registration as paid" onChange={event => setForm({ ...form, paid: event.target.checked })} />
              <strong>{form.paid ? 'Paid' : 'Unpaid'}</strong>
            </span>
          </label>
          <div className="passport-upload">
            <label htmlFor="passport-scan"><span>Passport Scan <i>Optional · PDF, JPG, JPEG, PNG · up to 5 MB</i></span><input ref={passportInput} id="passport-scan" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={event => setPassportFile(event.target.files?.[0] || null)} /></label>
            <CameraCapture documentScan subject="Passport scan" filename="passport-scan.jpg" facingMode="environment" onCapture={scan => {
              if (passportInput.current) passportInput.current.value = ''
              setPassportFile(scan)
            }} />
            {passportFile && <small>Selected: {passportFile.name}</small>}
            {passportFile && <div className="passport-actions"><ShareScan key={passportFile.lastModified} file={passportFile} /></div>}
            {passportFile && <button type="button" className="action" onClick={() => {
              if (passportInput.current) passportInput.current.value = ''
              setPassportFile(null)
            }}>Cancel selection</button>}
            {editing?.passportScan && <button type="button" className="action" onClick={() => downloadPassport(type, editing._id, editing.passportScan!.originalName)}>Download current scan</button>}
          </div>
        </div>
        <div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel</button><button type="submit" className="primary">{editing ? 'Save changes' : 'Save registration'} <span>→</span></button></div>
      </form>
    </section>
  )
}
function UserForm({ form, setForm, submit }: { form: UserFormData; setForm: (form: UserFormData) => void; submit: (event: FormEvent) => void }) {
  const field = (name: keyof UserFormData, label: string, type = 'text') => <label><span>{label}</span><input required type={type} minLength={name === 'username' ? 3 : name === 'password' || name === 'confirmPassword' ? 6 : undefined} value={form[name]} onChange={event => setForm({ ...form, [name]: event.target.value })} /></label>
  return <section className="content form-page"><form onSubmit={submit}><div className="form-heading"><div><span className="eyebrow">Superadmin access</span><h2>Create a user</h2><p>Only the superadmin can create Hargeisa or Jidda accounts.</p></div><span className="form-badge">Superadmin</span></div><div className="form-grid">{field('fullName', 'Full name')}{field('email', 'Email', 'email')}{field('username', 'Username')}{field('password', 'Password', 'password')}{field('confirmPassword', 'Confirm password', 'password')}<label><span>Dashboard branch</span><select required value={form.branch} onChange={event => setForm({ ...form, branch: event.target.value === 'jidda' ? 'jidda' : 'hargeisa' })}><option value="hargeisa">Hargeisa</option><option value="jidda">Jidda</option></select></label></div><div className="form-actions"><button className="primary" type="submit">Create user <span>→</span></button></div></form></section>
}
function UserDetailsFormPage({ title, form, setForm, submit, onCancel, allowPasswordChange = false }: { title: string; form: UserDetailsForm; setForm: (form: UserDetailsForm) => void; submit: (event: FormEvent) => void; onCancel: () => void; allowPasswordChange?: boolean }) {
  const [showPassword, setShowPassword] = useState(false)
  const field = (name: keyof UserDetailsForm, label: string, type = 'text') => <label><span>{label}</span><input required type={type} minLength={name === 'username' ? 3 : undefined} value={form[name]} onChange={event => setForm({ ...form, [name]: event.target.value })} /></label>
  return <section className="content form-page"><form onSubmit={submit}><div className="form-heading"><div><span className="eyebrow">Account settings</span><h2>{title}</h2><p>Update account details using the form below.</p></div><span className="form-badge">Account</span></div><div className="form-grid">{field('fullName', 'Full name')}{field('username', 'Username')}{field('email', 'Email', 'email')}{allowPasswordChange && <><label><span>New password <i>Optional · leave blank to keep current</i></span><div className="password-input"><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /><button type="button" aria-label={showPassword ? 'Hide new password' : 'Show new password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showPassword && <path d="m4 4 16 16" />}</svg></button></div></label><label><span>Confirm new password</span><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} value={form.confirmPassword} onChange={event => setForm({ ...form, confirmPassword: event.target.value })} /></label></>}</div>{allowPasswordChange && <p className="form-password-note">Passwords are stored as secure hashes, so the existing password cannot be viewed. Enter a new one to replace it.</p>}<div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel</button><button type="submit" className="primary">Save changes <span>→</span></button></div></form></section>
}
function PasswordFormPage({ user, form, setForm, submit, onCancel }: { user: AuthUser; form: PasswordFormData; setForm: (form: PasswordFormData) => void; submit: (event: FormEvent) => void; onCancel: () => void }) {
  return <section className="content form-page"><form onSubmit={submit}><div className="form-heading"><div><span className="eyebrow">Branch accounts</span><h2>Change password</h2><p>Set a new password for {user.username}.</p></div><span className="form-badge">Secure update</span></div><div className="form-grid"><label><span>New password</span><input required type="password" autoComplete="new-password" minLength={6} value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label><label><span>Confirm new password</span><input required type="password" autoComplete="new-password" minLength={6} value={form.confirmPassword} onChange={event => setForm({ ...form, confirmPassword: event.target.value })} /></label></div><div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel</button><button type="submit" className="primary">Save password <span>→</span></button></div></form></section>
}
function RegistrationTable({ type, records, openForm, openDetails, remove, dashboard }: { type: RegistrationType; records: Registration[]; openForm: (type: RegistrationType, record?: Registration) => void; openDetails: (type: RegistrationType, record: Registration) => void; remove: (type: RegistrationType, id: string) => void; dashboard: string }) {
  const [search, setSearch] = useState('')
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  const normalizedSearch = search.trim().toLowerCase()
  const filteredRecords = records.filter(record =>
    !normalizedSearch || [record.fullName, record.phone, record.passportNumber]
      .some(value => (value || '').toLowerCase().includes(normalizedSearch))
  ).sort((left, right) => (left.registrationNumber ?? Number.MAX_SAFE_INTEGER) - (right.registrationNumber ?? Number.MAX_SAFE_INTEGER))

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
          <thead><tr><th>ID</th><th>Customer</th><th>Passport Number</th><th>Go Date</th><th>Back Date</th><th>Phone</th><th>Actions</th></tr></thead>
          <tbody>
            {filteredRecords.length ? filteredRecords.map(record => <tr className="registration-row registration-row-clickable" key={record._id} onClick={() => openDetails(type, record)}>
              <td data-label="ID Number">{record.registrationNumber ?? '—'}</td>
              <td data-label="Customer"><button className="customer-open" title={record.fullName} onClick={event => { event.stopPropagation(); openDetails(type, record) }}>{record.fullName}</button></td>
              <td data-label="Passport Number">{record.passportNumber}</td>
              <td data-label="Go Date">{formatDate(record.goDate)}</td>
              <td data-label="Back Date">{formatDate(record.backDate)}</td>
              <td data-label="Phone">{record.phone || '—'}</td>
              <td data-label="Actions"><button className="action" onClick={event => { event.stopPropagation(); openForm(type, record) }}>Edit</button><button className="action danger" onClick={event => { event.stopPropagation(); remove(type, record._id) }}>Delete</button></td>
            </tr>) : <tr><td colSpan={7} className="empty">{records.length ? 'No matching registrations.' : 'No registrations yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}
function RegistrationDetailsPage({ type, record, onBack, backLabel, onUpdate, onDelete, downloadPassport, viewPassport, loadPassport }: { type: RegistrationType; record: Registration; onBack: () => void; backLabel?: string; onUpdate: () => void; onDelete: () => void; downloadPassport: (type: RegistrationType, id: string, name: string) => void; loadPassport: (type: RegistrationType, id: string, scan: PassportScan) => Promise<File>; viewPassport: (type: RegistrationType, id: string) => Promise<void> }) {
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  const initials = record.fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?'
  const item = (label: string, value: string, icon: RegistrationDetailIconName) => (
    <article className="registration-info" key={label}>
      <div className="registration-info-label"><span>{label}</span><RegistrationDetailIcon name={icon} /></div>
      <strong>{value || '—'}</strong>
    </article>
  )
  return (
    <section className="content registration-details-page">
      <div className="registration-detail-toolbar">
        <button className="secondary details-back" onClick={onBack}>← Back to {backLabel || `${labels[type]} registrations`}</button>
        <div className="registration-detail-toolbar-actions">
          <span className="registration-record-id">ID #{record.registrationNumber ?? '—'}</span>
          <button className="registration-print-button" onClick={() => window.print()}><RegistrationDetailIcon name="print" /><span>Print Voucher</span></button>
        </div>
      </div>
      <div className="registration-identity-card">
        <span className="registration-identity-accent" />
        <div className="registration-identity-main">
          <span className="registration-initials"><TravelerPhoto type={type} record={record} fallback={initials} /></span>
          <div>
            <span className="eyebrow">{labels[type]} registration</span>
            <h2>{record.fullName}</h2>
            <p>Registration information and travel details</p>
          </div>
        </div>
        <span className="registration-type-badge"><span />{labels[type]}</span>
      </div>
      <div className="registration-info-grid">
        {item('Phone', record.phone || '—', 'phone')}
        {item('Passport number', record.passportNumber, 'passport')}
        {item('Registration date', formatDate(record.date), 'calendar')}
        {item('Go date · Departure', formatDate(record.goDate), 'departure')}
        {item('Back date · Return', formatDate(record.backDate), 'return')}
        {item('Reference', record.reference, 'reference')}
        {item('Money amount', `$${(record.moneyAmount || 0).toLocaleString()}`, 'money')}
        <article className="registration-info">
          <div className="registration-info-label"><span>Payment status</span><RegistrationDetailIcon name="status" /></div>
          <span className={record.paid ? 'registration-payment-badge paid' : 'registration-payment-badge unpaid'}><span />{record.paid ? 'Paid' : 'Unpaid'}</span>
        </article>
        {item('Hotel', record.hotel || '—', 'hotel')}
        {type === 'visitors' && item('Places to visit', record.places || '—', 'places')}
        <article className="registration-info registration-passport-card">
          <div className="registration-info-label"><span>Passport scan</span><RegistrationDetailIcon name="file" /></div>
          {record.passportScan ? <div className="passport-actions"><button className="action" onClick={() => viewPassport(type, record._id)}>View</button><button className="action" onClick={() => downloadPassport(type, record._id, record.passportScan!.originalName)}>Download</button>
            <ShareScan key={record._id + record.passportScan.filename} load={() => loadPassport(type, record._id, record.passportScan!)} />
          </div> : <strong>Not uploaded</strong>}
        </article>
      </div>
      <div className="registration-operations">
        <div><span className="eyebrow">Operations</span><p>Choose an action to update or remove this registration.</p></div>
        <div className="registration-operation-actions"><button className="primary" onClick={onUpdate}>Update</button><button className="secondary registration-delete" onClick={onDelete}>Delete</button></div>
      </div>
    </section>
  )
}
type RegistrationDetailIconName = 'phone' | 'passport' | 'calendar' | 'departure' | 'return' | 'reference' | 'money' | 'status' | 'hotel' | 'places' | 'file' | 'print'
function RegistrationDetailIcon({ name }: { name: RegistrationDetailIconName }) {
  const paths: Record<RegistrationDetailIconName, string[]> = {
    phone: ['M7 3h10v18H7z', 'M11 18h2'],
    passport: ['M4 5h16v14H4z', 'M8 9h8', 'M8 12h8', 'M8 15h5'],
    calendar: ['M4 5h16v16H4z', 'M8 3v4', 'M16 3v4', 'M4 9h16'],
    departure: ['M3 12h18', 'm13 5 7 7-7 7', 'M4 7v10'],
    return: ['M21 12H3', 'm11 5-7 7 7 7', 'M20 7v10'],
    reference: ['M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z', 'm9 12 2 2 4-4'],
    money: ['M3 7h18v10H3z', 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
    status: ['M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z', 'm9 12 2 2 4-4'],
    hotel: ['M4 21V4h16v17', 'M8 8h2', 'M14 8h2', 'M8 12h2', 'M14 12h2', 'M10 21v-5h4v5'],
    places: ['M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z', 'M12 10a2.5 2.5 0 1 0 0 .01'],
    file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h8'],
    print: ['M6 9V2h12v7', 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2', 'M6 14h12v8H6z']
  }
  return <svg className="registration-detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name].map(path => <path d={path} key={path} />)}</svg>
}
function FlightsSection({ groups, activeType, setActiveType, openGroup }: { groups: FlightGroup[]; activeType: RegistrationType; setActiveType: (type: RegistrationType) => void; openGroup: (group: FlightGroup) => void }) {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const now = new Date()
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timeout = window.setTimeout(() => setToday(new Date()), nextMidnight.getTime() - now.getTime())
    return () => window.clearTimeout(timeout)
  }, [today])

  const types: RegistrationType[] = ['cumrah', 'hajj', 'visitors']
  const groupsByType = (type: RegistrationType) => groups
    .filter(group => group.type === type)
    .sort((left, right) => right.goDate.localeCompare(left.goDate) || left.backDate.localeCompare(right.backDate))
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
  const activeGroups = groupsByType(activeType)
  return (
    <section className="content flights-page">
      <div className="flight-section-heading">
        <div>
          <span className="eyebrow">Passenger manifest</span>
          <h2>Flights by travel dates</h2>
        </div>
        <span className="form-badge">{groups.length} flight groups</span>
      </div>
      <div className="flight-type-tabs" role="tablist" aria-label="Flight registration type">
        {types.map(type => {
          const count = groupsByType(type).length
          return (
            <button
              className={activeType === type ? 'flight-type-tab active' : 'flight-type-tab'}
              id={`flight-tab-${type}`}
              key={type}
              role="tab"
              type="button"
              aria-selected={activeType === type}
              aria-controls="flight-date-groups"
              onClick={() => setActiveType(type)}
            >
              <span>{labels[type]} Flights</span>
              <small>{count}</small>
            </button>
          )
        })}
      </div>
      <div className="flight-date-grid" id="flight-date-groups" role="tabpanel" aria-labelledby={`flight-tab-${activeType}`}>
        {activeGroups.length ? activeGroups.map(group => {
          const status = flightDateStatus(group.goDate, group.backDate, today)
          const key = `${group.type}|${group.goDate}|${group.backDate}`
          return (
            <article
              className="flight-date-card"
              key={key}
            >
              <button
                type="button"
                className="flight-date-open"
                onClick={() => openGroup(group)}
                aria-label={`Open ${labels[activeType]} flight group${group.flightNumber ? ` #${group.flightNumber}` : ''} departing ${formatDate(group.goDate)} and returning ${formatDate(group.backDate)}`}
              >
                <span className="flight-date-card-top">
                  <span className="flight-plane-badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" /></svg>
                  </span>
                  <span className="flight-date-label">{group.flightNumber ? `Flight #${group.flightNumber}` : 'Go / Back Dates'}</span>
                  {status && <span className={`flight-status-badge flight-status-${status.kind}`}>
                    {status.kind === 'pending' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>}
                    {status.label}
                  </span>}
                </span>
                <span className="flight-date-main">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" /></svg>
                  <span className="flight-date-lines">
                    <span><strong>Go:</strong> {formatDate(group.goDate)}</span>
                    <span><strong>Back:</strong> {formatDate(group.backDate)}</span>
                  </span>
                </span>
                <span className="flight-date-footer">
                  <span className="flight-passenger-count">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg>
                    <span><strong>{group.passengerCount}</strong> {group.passengerCount === 1 ? 'passenger' : 'passengers'}</span>
                  </span>
                  <span className="flight-card-divider" aria-hidden="true" />
                  <span className="flight-view-group">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12s3.5-6 9.75-6 9.75 6 9.75 6-3.5 6-9.75 6-9.75-6-9.75-6Z" /><circle cx="12" cy="12" r="2.5" /></svg>
                    <span>View group</span><b aria-hidden="true">→</b>
                  </span>
                </span>
              </button>
              <FlightCardArtwork />
            </article>
          )
        }) : (
          <div className="flight-no-groups">
            <strong>No {labels[activeType]} flight groups</strong>
            <p>Groups appear when registrations have Go and Back dates.</p>
          </div>
        )}
      </div>
    </section>
  )
}
function FlightManagementPage({ group, onBack, openForm, openDetails, remove, dashboard, onDeleteGroup }: { group: FlightGroup; onBack: () => void; openForm: (type: RegistrationType, record?: Registration) => void; openDetails: (type: RegistrationType, record: Registration) => void; remove: (type: RegistrationType, id: string) => void; dashboard: string; onDeleteGroup: (group: FlightGroup) => Promise<void> }) {
  const [deleting, setDeleting] = useState(false)
  const type = group.type
  const records = group.passengers
    .slice()
    .sort((left, right) => left.fullName.localeCompare(right.fullName))
  const formatDate = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—'
  const deleteGroup = async () => {
    setDeleting(true)
    try {
      await onDeleteGroup(group)
    } finally {
      setDeleting(false)
    }
  }
  return (
    <>
      <section className="content flight-management-header">
        <button className="secondary details-back" onClick={onBack}>← Back to Flights</button>
        <div className="details-page-heading">
          <div>
            <span className="eyebrow">{labels[type]} flight group{group.flightNumber ? ` #${group.flightNumber}` : ''}</span>
            <h2>{formatDate(group.goDate)} – {formatDate(group.backDate)}</h2>
            <p>Passengers on this flight group.</p>
          </div>
          <div className="flight-group-actions">
            <span className="form-badge">{records.length} {records.length === 1 ? 'passenger' : 'passengers'}</span>
            <button type="button" className="flight-delete-button" disabled={deleting} onClick={deleteGroup}>
              {deleting ? 'Deleting…' : 'Delete group'}
            </button>
          </div>
        </div>
      </section>
      <RegistrationTable type={type} records={records} openForm={openForm} openDetails={openDetails} remove={remove} dashboard={dashboard} />
    </>
  )
}
function FlightCardArtwork() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const fuselageGradient = `flight-fuselage-${id}`
  const wingGradient = `flight-wing-${id}`
  return (
    <div className="flight-card-art" aria-hidden="true">
      <span className="flight-art-cloud flight-art-cloud-one" />
      <span className="flight-art-cloud flight-art-cloud-two" />
      <svg className="flight-art-wave" viewBox="0 0 64 160" preserveAspectRatio="none" fill="currentColor">
        <path d="M0 0h48C16 52 16 108 48 160H0z" />
      </svg>
      <svg className="flight-card-airplane" viewBox="0 0 260 130" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="m138 56-30-24 10-2 38 21z" fill="#d6d3d1" />
        <path d="m108 32-4-4 4-1 4 4z" fill="var(--brand-hover)" />
        <path d="m68 74-20-31 13-1 26 26z" fill="var(--brand)" />
        <path d="m68 74-20-31 6-.5 21 28.5z" fill="var(--brand)" />
        <path d="m65 76-20-4 6-3 24 3zm3 3-16 5 5 2 19-6z" fill="#e7e5e4" />
        <path d="M58 76c0 0 97-28 156-42 14-3 24-1 27 4 2 4-7 11-23 16-56 17-144 32-158 30-5-1-5-7-2-8Z" fill={`url(#${fuselageGradient})`} />
        <path d="M76 74c46-12 102-28 150-38 2 1 2 2-1 3-47 11-103 26-149 37z" fill="var(--brand-hover)" />
        <path d="m222 36.5 9-1.5c3 .5 4 2.5 2 4l-10 1.5z" fill="#292524" />
        <g fill="#44403c" opacity=".75">
          <circle cx="105" cy="64" r="1.2" /><circle cx="112" cy="62" r="1.2" /><circle cx="119" cy="60" r="1.2" />
          <circle cx="126" cy="58" r="1.2" /><circle cx="133" cy="56" r="1.2" /><circle cx="140" cy="54" r="1.2" />
          <circle cx="147" cy="52" r="1.2" /><circle cx="154" cy="50" r="1.2" /><circle cx="161" cy="48" r="1.2" />
          <circle cx="168" cy="46" r="1.2" /><circle cx="175" cy="44" r="1.2" /><circle cx="182" cy="42" r="1.2" />
          <circle cx="189" cy="40" r="1.2" /><circle cx="196" cy="38.5" r="1.2" /><circle cx="203" cy="37" r="1.2" />
        </g>
        <path d="m148 61-52 28 15 2 61-33z" fill={`url(#${wingGradient})`} />
        <path d="m103 88 55-28" stroke="#a8a29e" strokeWidth=".8" />
        <path d="m96 89-7-7 5-1 7 7z" fill="var(--brand-hover)" />
        <path d="m138 71 16-4c4-1 6 5 2 7l-16 4c-4 1-5-6-2-7Z" fill="#a8a29e" />
        <ellipse cx="156" cy="70.5" rx="2.2" ry="3.5" transform="rotate(-15 156 70.5)" fill="#292524" />
        <defs>
          <linearGradient id={fuselageGradient} x1="140" y1="35" x2="150" y2="85" gradientUnits="userSpaceOnUse">
            <stop stopColor="#fff" />
            <stop offset=".65" stopColor="#faf7f2" />
            <stop offset="1" stopColor="#e7e5e4" />
          </linearGradient>
          <linearGradient id={wingGradient} x1="130" y1="60" x2="130" y2="94" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f5f5f4" />
            <stop offset="1" stopColor="#a8a29e" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  )
}
function RecycleBin({ records, restore, permanentlyDelete }: { records: DeletedRecord[]; restore: (id: string) => void; permanentlyDelete: (id: string) => void }) { return <section className="content"><div className="table-heading"><div><span className="eyebrow">Archived records</span><h2>Recycle Bin</h2><p>Deleted records stay here until restored or permanently removed.</p></div><span className="form-badge">{records.length} archived</span></div><div className="table-wrap"><table><thead><tr><th>Customer</th><th>Type</th><th>Original data</th><th>Deleted by</th><th>Deleted date</th><th>Actions</th></tr></thead><tbody>{records.length ? records.map(item => <tr key={item._id}><td data-label="Customer"><strong>{item.record.fullName || item.record.username}</strong><small>{item.record.phone || item.record.branch}</small></td><td data-label="Type">{item.recordType === 'user' ? 'User account' : `${labels[item.recordType]} registration`}</td><td data-label="Original data">{item.recordType === 'user' ? item.record.username : `${item.record.reference || '—'} · $${(item.record.moneyAmount || 0).toLocaleString()}`}</td><td data-label="Deleted by">{item.deletedBy?.fullName || item.deletedBy?.username || 'Unknown'}</td><td data-label="Deleted date">{new Date(item.deletedAt).toLocaleDateString()}</td><td data-label="Actions"><button className="action" onClick={() => alert(`${item.record.fullName || item.record.username}\n${item.recordType}\nDeleted by: ${item.deletedBy?.fullName || 'Unknown'}`)}>View</button><button className="action" onClick={() => restore(item._id)}>Restore</button><button className="action danger" onClick={() => permanentlyDelete(item._id)}>Permanently delete</button></td></tr>) : <tr><td colSpan={6} className="empty">The Recycle Bin is empty.</td></tr>}</tbody></table></div></section> }
function UsersTable({ users, deleteUser, onEdit, onPasswordChange }: { users: AuthUser[]; deleteUser: (id: string) => void; onEdit: (user: AuthUser) => void; onPasswordChange: (user: AuthUser) => void }) { return <section className="content"><div className="table-heading"><div><span className="eyebrow">Branch accounts</span><h2>Created users</h2><p>Passwords are never displayed.</p></div><button className="primary" onClick={() => window.dispatchEvent(new Event('open-user-form'))}>＋ Create user</button></div><div className="table-wrap"><table><thead><tr><th>Full name</th><th>Username</th><th>Dashboard</th><th>Created date</th><th>Actions</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td data-label="Full name"><strong>{user.fullName}</strong></td><td data-label="Username">{user.username}</td><td data-label="Dashboard">{user.branch}</td><td data-label="Created date">{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}</td><td data-label="Actions"><button className="action" onClick={() => onEdit(user)}>Edit</button><button className="action" onClick={() => onPasswordChange(user)}>Change password</button><button className="action danger" onClick={() => deleteUser(user.id)}>Delete</button></td></tr>)}</tbody></table></div></section> }
export default App
