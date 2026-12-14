import { useState, type FormEvent } from 'react';

export function FilePasswordModal({ fileName, error, onCancel, onSubmit }: { fileName: string; error: string; onCancel: () => void; onSubmit: (password: string) => void }) {
  const [password, setPassword] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(password);
  };
  return <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-4">
    <form onSubmit={submit} className="w-full max-w-md rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
      <h3 className="text-lg font-black text-[#003399]">File Password Required</h3>
      <p className="mt-2 text-sm text-slate-600">Enter the password to unlock <strong>{fileName}</strong>.</p>
      <label className="mt-4 block text-xs font-bold text-slate-600">File password<input autoFocus type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="field mt-2" /></label>
      {error && <p role="alert" className="mt-3 text-sm font-bold text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onCancel} className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button><button type="submit" className="rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-sm font-black text-white">Unlock File</button></div>
    </form>
  </div>;
}
