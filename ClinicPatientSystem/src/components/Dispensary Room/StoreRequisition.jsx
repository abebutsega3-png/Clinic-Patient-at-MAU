import { Fragment, useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, FileText, PackagePlus, Plus, RefreshCw, Send } from 'lucide-react';
import { io } from 'socket.io-client';
import { useAuth } from '../context/AuthContext.jsx';

const blankItem = () => ({
  itemCode: '',
  itemDescription: '',
  uom: 'PKT',
  itemCategory: 'Medical Supplies',
  requestedQty: 1,
  dateRequired: '',
  remark: '',
});

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const statusClassNames = {
  'Pending Approval': 'bg-amber-100 text-amber-800',
  Approved: 'bg-emerald-100 text-emerald-800',
  'Partially Issued': 'bg-sky-100 text-sky-800',
  Issued: 'bg-sky-100 text-sky-800',
  'Issued (Model 22)': 'bg-sky-100 text-sky-800',
  'Partially Received': 'bg-violet-100 text-violet-800',
  Received: 'bg-emerald-100 text-emerald-800',
  Rejected: 'bg-rose-100 text-rose-800',
};

const autoGrowTextArea = (textarea) => {
  if (!textarea) return;
  textarea.style.height = '0px';
  textarea.style.height = `${textarea.scrollHeight}px`;
};

export default function StoreRequisition({ initialTab = '', receivingOnly = false }) {
  const { token, user } = useAuth();
  const roleNames = [user?.activeRole, user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])]
    .filter(Boolean)
    .map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' '));
  const canCreate = roleNames.some((role) => ['pharmacist', 'drug store manager', 'dispensary room'].includes(role));
  const canManage = roleNames.some((role) => [
    'clinic head', 'clinic manager', 'drug store', 'drug store manager',
    'main store keeper', 'main storekeeper', 'store keeper', 'storekeeper',
  ].includes(role));
  const [activeTab, setActiveTab] = useState(initialTab || (canCreate ? 'new' : 'history'));
  const [reason, setReason] = useState('Routine Restock');
  const [items, setItems] = useState([blankItem()]);
  const [history, setHistory] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [inventoryError, setInventoryError] = useState('');
  const [workflow, setWorkflow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sourceSubInventory, setSourceSubInventory] = useState('Dispensary Main Store');
  const [preparedBy, setPreparedBy] = useState(user?.name || user?.username || '');
  const [model20Number, setModel20Number] = useState('');
  const [dateRequested, setDateRequested] = useState(() => new Date().toISOString().slice(0, 10));
  const [transactionType, setTransactionType] = useState('Regular');

  const loadRequisitions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/requisitions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !Array.isArray(result.data)) {
        throw new Error(result?.message || result?.error || `Unable to load requisitions (${response.status}).`);
      }
      setHistory(result.data);
      if (canCreate) {
        const stockResponse = await fetch('/api/inventory/stock', {
          headers: { Authorization: ['Bearer', token].join(' ') },
        });
        const stockResult = await stockResponse.json().catch(() => null);
        if (!stockResponse.ok || !stockResult?.success || !Array.isArray(stockResult.data)) {
          setInventoryError(stockResult?.message || `Unable to load low-stock suggestions (${stockResponse.status}).`);
        } else {
          setInventory(stockResult.data);
          setInventoryError('');
        }
      }
    } catch (loadError) {
      console.error('Failed to load store requisitions:', loadError);
      setError(loadError.message || 'Unable to load store requisitions.');
    } finally {
      setLoading(false);
    }
  }, [canCreate, token]);

  useEffect(() => {
    void Promise.resolve().then(loadRequisitions);
  }, [loadRequisitions]);

  useEffect(() => {
    const socket = io({ auth: { token } });
    socket.on('store-requisition-updated', loadRequisitions);
    socket.on('clinic:inventory-updated', loadRequisitions);
    return () => {
      socket.off('store-requisition-updated', loadRequisitions);
      socket.off('clinic:inventory-updated', loadRequisitions);
      socket.disconnect();
    };
  }, [loadRequisitions, token]);

  const handleItemChange = (index, field, value) => {
    setItems((current) => current.map((item, itemIndex) => (
      itemIndex === index
        ? { ...item, [field]: value }
        : item
    )));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        reason,
        model20Number: model20Number.trim(),
        sourceSubInventory,
        preparedBy,
        dateRequested,
        destination: 'Drug Store',
        transactionType,
        items: items.map((item) => ({
          ...item,
          itemCode: item.itemCode.trim(),
          itemDescription: item.itemDescription.trim(),
          itemCategory: item.itemCategory,
          requestedQty: Number(item.requestedQty),
        })),
      };
      const response = await fetch('/api/requisitions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result.data) {
        throw new Error(result?.message || result?.error || `Unable to submit requisition (${response.status}).`);
      }
      setHistory((current) => [result.data, ...current.filter((entry) => entry._id !== result.data._id)]);
      setItems([blankItem()]);
      setReason('Routine Restock');
      setModel20Number('');
      setDateRequested(new Date().toISOString().slice(0, 10));
      setTransactionType('Regular');
      setNotice(`Requisition ${result.data.requisitionNo} submitted successfully.`);
      setActiveTab('history');
    } catch (submitError) {
      console.error('Failed to submit store requisition:', submitError);
      setError(submitError.message || 'Unable to submit store requisition.');
    } finally {
      setSaving(false);
    }
  };

  const addItem = () => setItems((current) => [...current, blankItem()]);
  const removeItem = (index) => setItems((current) => (
    current.length > 1 ? current.filter((_, itemIndex) => itemIndex !== index) : current
  ));

  const addLowStockItem = (inventoryItem) => {
    const suggestedQty = Math.max(
      1,
      Number(inventoryItem.effectiveReorderLevel || 0) - Number(inventoryItem.availableQuantity || 0),
    );
    setItems((current) => {
      const existingIndex = current.findIndex((item) => item.itemCode.toLowerCase() === String(inventoryItem.itemCode || '').toLowerCase());
      if (existingIndex < 0) {
        return [...current, {
          itemCode: inventoryItem.itemCode || '',
          itemDescription: inventoryItem.itemName || '',
          uom: inventoryItem.unit || 'EA',
          itemCategory: inventoryItem.category || 'Medical Supplies',
          requestedQty: suggestedQty,
        }];
      }
      return current.map((item, index) => (
        index === existingIndex ? { ...item, requestedQty: Math.max(Number(item.requestedQty) || 0, suggestedQty) } : item
      ));
    });
    setNotice(`${inventoryItem.itemName} added to the requisition form.`);
    setError('');
    setActiveTab('new');
  };

  const openWorkflow = (request) => {
    setWorkflow({
      requestId: request._id,
      reviews: request.items.map((item) => ({ requisitionItemId: item._id, approvedQty: item.approvedQty || item.requestedQty })),
      issues: request.items.map((item) => ({ requisitionItemId: item._id, quantity: Math.max(0, item.approvedQty - item.issuedQty) })),
      receipts: request.items.map((item) => ({
        requisitionItemId: item._id,
        quantity: Math.max(0, item.issuedQty - item.receivedQty),
        batchNumber: '',
        serialNumber: '',
        expiryDate: '',
        unitPrice: 0,
      })),
      model22Reference: '',
      approvalRemark: '',
    });
    setError('');
    setNotice('');
  };

  const updateWorkflow = (group, index, field, value) => {
    setWorkflow((current) => ({
      ...current,
      [group]: current[group].map((item, itemIndex) => (
        itemIndex === index
          ? { ...item, [field]: ['quantity', 'approvedQty', 'unitPrice'].includes(field) ? Number(value) : value }
          : item
      )),
    }));
  };

  const submitWorkflow = async (requestId, endpoint, payload, successMessage) => {
    setProcessing(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/requisitions/${encodeURIComponent(requestId)}/${endpoint}`, {
        method: 'PATCH',
        headers: {
          Authorization: ['Bearer', token].join(' '),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || `Unable to process requisition (${response.status}).`);
      }
      setNotice(result.message || successMessage);
      setWorkflow(null);
      await loadRequisitions();
    } catch (actionError) {
      console.error(`Failed to process requisition ${endpoint}:`, actionError);
      setError(actionError.message || 'Unable to process requisition.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <section className="min-h-screen space-y-5 bg-slate-100 p-4 text-xs sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-sm font-bold text-slate-800">{receivingOnly ? 'Stock Receiving (Model 22)' : 'Drug Requisition (Model 20)'}</h1>
          <p className="mt-1 text-[11px] text-slate-500">{receivingOnly ? 'Verify and receive issued stock from the MAU Drug Store' : 'Submit an MKDU Model 20 requisition to the MAU Drug Store'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && !receivingOnly && <button type="button" onClick={() => { setActiveTab('new'); setError(''); setNotice(''); }} className={`rounded-lg px-3.5 py-2 font-bold transition ${activeTab === 'new' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>New Model 20</button>}
          <button type="button" onClick={() => { setActiveTab('history'); setError(''); setNotice(''); }} className={`rounded-lg px-3.5 py-2 font-bold transition ${activeTab === 'history' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{receivingOnly ? 'Receive Model 22 Stock' : 'Model 20 History'}</button>
          <button type="button" aria-label="Refresh requisitions" disabled={loading} onClick={() => void loadRequisitions()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </header>

      {error && <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {activeTab === 'new' && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }}
          className="space-y-4 rounded-lg border border-slate-400 bg-white p-3 shadow-sm sm:p-5"
        >
          {!receivingOnly && (
            <header className="border-b-2 border-slate-700 pb-3 text-center leading-tight">
              <p className="text-xs font-bold text-slate-950">The Federal Democratic Republic of Ethiopia</p>
              <p className="mt-1 text-sm font-black text-slate-950">Mekdela Amba University</p>
              <h1 className="mt-1 text-sm font-black text-slate-950">Print Model20 Report</h1>
            </header>
          )}
          <div className="grid gap-3 border-y border-slate-300 py-3 sm:grid-cols-3">
            <label className="text-xs font-bold text-slate-800">Source Sub-Inventory *
              <select value={sourceSubInventory} onChange={(event) => setSourceSubInventory(event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                <option value="Dispensary Main Store">Dispensary Main Store</option>
                <option value="Clinical Pharmacy">Clinical Pharmacy</option>
              </select>
            </label>
            <label className="text-xs font-bold text-slate-800">Prepared By *
              <select value={preparedBy} onChange={(event) => setPreparedBy(event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                <option value={user?.name || user?.username || ''}>{user?.name || user?.username || '—'}</option>
              </select>
            </label>
            <label className="text-xs font-bold text-slate-800">Destination *
              <input value="Drug Store" readOnly style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-800">Model 20 Number
              <input value={model20Number} onChange={(event) => setModel20Number(event.target.value)} placeholder="Generated when submitted" maxLength={100} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-800">Date Requested *
              <input type="date" value={dateRequested} onChange={(event) => setDateRequested(event.target.value)} required style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-800">Transaction Type *
              <select value={transactionType} onChange={(event) => setTransactionType(event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                <option value="Regular">Regular</option>
                <option value="Emergency">Emergency</option>
                <option value="Move Order Issue">Move Order Issue</option>
              </select>
            </label>
          </div>

          <section className="rounded border border-slate-300 bg-slate-50 p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-800">Low / Out-of-Stock Suggestions</h2>
              <span className="font-bold text-slate-700">{inventory.filter((item) => ['low_stock', 'out_of_stock'].includes(item.computedStatus)).length} items</span>
            </div>
            {inventoryError && <p role="status" className="mt-3 text-amber-900">{inventoryError}</p>}
            {!inventoryError && inventory.length === 0 && <p className="mt-3 text-amber-900">No stock suggestions are currently available.</p>}
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {inventory.filter((item) => ['low_stock', 'out_of_stock'].includes(item.computedStatus)).map((item) => (
                <article key={item._id} className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-800">{item.itemName}</p>
                    <p className="text-[11px] text-slate-500">{item.itemCode || 'No item code'} · Available {item.availableQuantity ?? 0} / reorder {item.effectiveReorderLevel ?? 0} {item.unit}</p>
                  </div>
                  <button type="button" onClick={() => addLowStockItem(item)} disabled={!item.itemCode} title={!item.itemCode ? 'Add an item code in Inventory before requesting this item.' : ''} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-100 px-2 py-1.5 font-bold text-amber-900 hover:bg-amber-200 disabled:opacity-50"><PackagePlus className="h-3.5 w-3.5" /> Add</button>
                </article>
              ))}
            </div>
          </section>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-800">Requested Items</h2>
              <button type="button" onClick={addItem} className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-3 py-1.5 font-bold text-sky-700 hover:bg-sky-200"><Plus className="h-3.5 w-3.5" /> Add Item</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1250px] border-collapse text-center">
                <thead className="bg-slate-100 text-slate-700"><tr>
                  <th className="border border-slate-300 p-2">S/No.</th><th className="border border-slate-300 p-2">Item Code</th><th className="border border-slate-300 p-2">Item Description</th><th className="border border-slate-300 p-2">UOM</th><th className="border border-slate-300 p-2">Quantity</th><th className="border border-slate-300 p-2">Date Required</th><th className="border border-slate-300 p-2">Remark</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item, index) => (
                    <tr key={index}>
                      <td className="border border-slate-300 p-2 text-center">{index + 1}</td>
                      <td className="w-40 border border-slate-300 p-2 align-top">
                        <textarea
                          rows={1}
                          placeholder="Item code"
                          value={item.itemCode}
                          onChange={(event) => handleItemChange(index, 'itemCode', event.target.value)}
                          onInput={(event) => autoGrowTextArea(event.currentTarget)}
                          maxLength={80}
                          required
                          style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt', overflowWrap: 'anywhere', wordBreak: 'break-word', resize: 'none', overflowY: 'hidden' }}
                          className="h-11 min-h-11 min-w-0 w-full rounded border border-slate-300 px-3 py-2 leading-relaxed whitespace-pre-wrap break-words"
                        />
                      </td>
                      <td className="w-[22rem] border border-slate-300 p-2 align-top">
                        <textarea
                          rows={1}
                          placeholder="Medicine / supply description"
                          value={item.itemDescription}
                          onChange={(event) => handleItemChange(index, 'itemDescription', event.target.value)}
                          onInput={(event) => autoGrowTextArea(event.currentTarget)}
                          maxLength={200}
                          required
                          style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt', overflowWrap: 'anywhere', wordBreak: 'break-word', resize: 'none', overflowY: 'hidden' }}
                          className="h-11 min-h-11 min-w-0 w-full rounded border border-slate-300 px-3 py-2 text-left leading-relaxed whitespace-pre-wrap break-words"
                        />
                      </td>
                      <td className="w-28 border border-slate-300 p-2">
                        <select value={item.uom} onChange={(event) => handleItemChange(index, 'uom', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="h-11 min-w-0 w-full rounded border border-slate-300 px-2 py-2">
                          <option value="PKT">PKT</option><option value="EA">EA</option><option value="LT">LT</option><option value="Tablet">Tablet</option><option value="Bottle">Bottle</option>
                        </select>
                      </td>
                      <td className="w-32 border border-slate-300 p-2"><input type="number" min="1" step="1" value={item.requestedQty} onChange={(event) => handleItemChange(index, 'requestedQty', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="h-11 min-w-0 w-full rounded border border-slate-300 px-3 py-2 text-sky-700" required /></td>
                      <td className="w-44 border border-slate-300 p-2"><input type="date" value={item.dateRequired} onChange={(event) => handleItemChange(index, 'dateRequired', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="h-11 min-w-0 w-full rounded border border-slate-300 px-3 py-2" /></td>
                      <td className="w-[18rem] border border-slate-300 p-2 align-top">
                        <textarea
                          rows={1}
                          value={item.remark}
                          onChange={(event) => handleItemChange(index, 'remark', event.target.value)}
                          onInput={(event) => autoGrowTextArea(event.currentTarget)}
                          placeholder="Remark"
                          maxLength={250}
                          style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt', overflowWrap: 'anywhere', wordBreak: 'break-word', resize: 'none', overflowY: 'hidden' }}
                          className="h-11 min-h-11 min-w-0 w-full rounded border border-slate-300 px-3 py-2 leading-relaxed whitespace-pre-wrap break-words"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button type="submit" disabled={saving || loading} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-50">
              <Send className="h-4 w-4" />{saving ? 'Submitting…' : 'Submit to Drug Store'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'history' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {receivingOnly && (
            <header className="border-b-2 border-slate-700 px-5 py-4 text-center">
              <p className="text-xs font-bold text-slate-950">The Federal Democratic Republic of Ethiopia</p>
              <p className="mt-1 text-sm font-black text-slate-950">Mekdela Amba University</p>
              <h2 className="mt-1 text-sm font-black text-slate-950">Receipt For Articles Or Property Issued</h2>
            </header>
          )}
          <header className="border-b border-slate-200 p-4"><h2 className="font-bold text-slate-800">{receivingOnly ? 'Model 22 Receiving' : 'Model 20 Requisition History'}</h2><p className="mt-1 text-slate-500">{receivingOnly ? 'Verify issued items and receive them into Dispensary Inventory' : 'Requests submitted to the MAU Drug Store'}</p></header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left">
              <thead className="bg-slate-50 text-slate-500"><tr>
                <th className="p-3">Model 20 Number</th><th className="p-3">Date Requested</th><th className="p-3">Requested By</th><th className="p-3">Reason</th><th className="p-3">Status</th><th className="p-3">Model 22 No.</th><th className="p-3">Items</th><th className="p-3">Workflow</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan="8" className="p-8 text-center text-slate-500">Loading requisition history…</td></tr>
                  : history.length ? history.map((request) => {
                    const canReview = canManage && ['Pending Approval', 'Partially Issued', 'Partially Received'].includes(request.status);
                    const canIssue = canManage && ['Approved', 'Partially Issued', 'Partially Received', 'Issued', 'Issued (Model 22)'].includes(request.status)
                      && request.items.some((item) => Number(item.approvedQty) > Number(item.issuedQty));
                    const canReceive = canCreate && ['Partially Issued', 'Issued', 'Issued (Model 22)', 'Partially Received'].includes(request.status)
                      && request.items.some((item) => Number(item.issuedQty) > Number(item.receivedQty));
                    const isOpen = workflow?.requestId === request._id;
                    return (
                      <Fragment key={request._id}>
                        <tr className="hover:bg-slate-50">
                          <td className="p-3 font-bold text-sky-700">{request.requisitionNo}</td>
                          <td className="p-3 text-slate-600">{formatDate(request.createdAt)}</td>
                          <td className="p-3 text-slate-600">{request.requestedBy || '—'}</td>
                          <td className="p-3 font-semibold text-slate-800">{request.reason}</td>
                          <td className="p-3">
                            {request.status === 'Pending Approval' ? (
                              <button type="button" disabled className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800">
                                Submitted to Drug Store
                              </button>
                            ) : (
                              <StatusBadge status={request.status} />
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-600">{(request.model22Issues || []).map((entry) => entry.model22Reference).join(', ') || request.model22Reference || '—'}</td>
                          <td className="p-3">{Array.isArray(request.items) ? request.items.length : 0} items</td>
                          <td className="p-3">
                            {(canReview || canIssue || canReceive) && (
                              <button type="button" onClick={() => isOpen ? setWorkflow(null) : openWorkflow(request)} className="rounded-md bg-sky-100 px-2.5 py-1.5 font-bold text-sky-800 hover:bg-sky-200">
                                {isOpen ? 'Close' : canReview ? 'Review' : canIssue ? 'Record Issue' : 'Confirm Receipt'}
                              </button>
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td colSpan="8" className="p-0">
                            <div className="border-t border-slate-100 px-4 py-2">
                              <p className="text-[11px] text-slate-600">
                                {request.items.map((item) => `${item.itemDescription}: requested ${item.requestedQty}, approved ${item.approvedQty || 0}, issued ${item.issuedQty || 0}, received ${item.receivedQty || 0}`).join(' · ')}
                              </p>
                              {request.approvalRemark && <p className="mt-1 text-[11px] text-slate-500">Store remark: {request.approvalRemark}</p>}
                              {isOpen && workflow && (
                                <div className="mt-3 space-y-3 rounded-lg border border-sky-100 bg-slate-50 p-4">
                                  {canReview && (
                                    <section className="space-y-2">
                                      <h3 className="font-bold text-slate-800">Approve requested quantities</h3>
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[560px] text-left">
                                          <thead><tr className="text-slate-500"><th className="p-2">Item</th><th className="p-2">Requested</th><th className="p-2">Approved</th></tr></thead>
                                          <tbody>{request.items.map((item, index) => (
                                            <tr key={item._id}>
                                              <td className="p-2">{item.itemDescription}</td><td className="p-2">{item.requestedQty} {item.uom}</td>
                                              <td className="p-2"><input type="number" min={item.issuedQty || 0} max={item.requestedQty} step="any" value={workflow.reviews[index].approvedQty} onChange={(event) => updateWorkflow('reviews', index, 'approvedQty', event.target.value)} className="w-28 rounded border border-slate-300 p-2" /></td>
                                            </tr>
                                          ))}</tbody>
                                        </table>
                                      </div>
                                      <input value={workflow.approvalRemark} onChange={(event) => setWorkflow((current) => ({ ...current, approvalRemark: event.target.value }))} placeholder="Approval / rejection remark" maxLength={500} className="w-full rounded border border-slate-300 p-2" />
                                      <div className="flex flex-wrap gap-2">
                                        <button type="button" disabled={processing} onClick={() => void submitWorkflow(request._id, 'decision', { decision: 'approve', approvalRemark: workflow.approvalRemark, items: workflow.reviews }, 'Request approved.')} className="rounded bg-emerald-700 px-3 py-2 font-bold text-white disabled:opacity-50">Approve</button>
                                        {request.status === 'Pending Approval' && <button type="button" disabled={processing} onClick={() => void submitWorkflow(request._id, 'decision', { decision: 'reject', approvalRemark: workflow.approvalRemark }, 'Request rejected.')} className="rounded bg-rose-700 px-3 py-2 font-bold text-white disabled:opacity-50">Reject</button>}
                                      </div>
                                    </section>
                                  )}
                                  {canIssue && (
                                    <section className="space-y-2 border-t border-slate-200 pt-3">
                                      <h3 className="font-bold text-slate-800">Record Model 22 issue</h3>
                                      <input required value={workflow.model22Reference} onChange={(event) => setWorkflow((current) => ({ ...current, model22Reference: event.target.value }))} placeholder="Model 22 issue voucher number" maxLength={100} className="w-full rounded border border-slate-300 p-2 sm:max-w-sm" />
                                      <div className="grid gap-2 sm:grid-cols-2">
                                        {request.items.map((item, index) => (
                                          <label key={item._id} className="rounded border border-slate-200 bg-white p-3">
                                            <span className="block font-semibold">{item.itemDescription} · outstanding approved {Math.max(0, item.approvedQty - item.issuedQty)} {item.uom}</span>
                                            <input type="number" min="0" max={Math.max(0, item.approvedQty - item.issuedQty)} step="any" value={workflow.issues[index].quantity} onChange={(event) => updateWorkflow('issues', index, 'quantity', event.target.value)} className="mt-2 w-full rounded border border-slate-300 p-2" />
                                          </label>
                                        ))}
                                      </div>
                                      <button type="button" disabled={processing} onClick={() => void submitWorkflow(request._id, 'issue', { model22Reference: workflow.model22Reference, items: workflow.issues.filter((item) => item.quantity > 0) }, 'Model 22 issue recorded.')} className="rounded bg-sky-700 px-3 py-2 font-bold text-white disabled:opacity-50">Save Model 22 Issue</button>
                                    </section>
                                  )}
                                  {canReceive && (
                                    <section
                                      style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }}
                                      className="space-y-3 border-t border-slate-200 pt-3"
                                    >
                                      <div className="grid gap-2 border-y border-slate-300 py-2 text-left sm:grid-cols-2">
                                        <p><strong>Model 22 No.:</strong> {request.model22Reference || '—'}</p>
                                        <p><strong>Issued Date:</strong> {formatDate(request.issuedAt)}</p>
                                        <p><strong>Transaction Type:</strong> Move Order Issue</p>
                                        <p><strong>Destination:</strong> Clinical Pharmacy</p>
                                      </div>
                                      <p className="text-left">Confirm only quantities physically received against the Model 22 voucher. Batch, expiry, and unit price are required to update stock safely.</p>
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[1500px] border-collapse text-center">
                                          <thead className="bg-slate-100 text-slate-800">
                                            <tr>
                                              <th className="border border-slate-300 p-2">S/No.</th>
                                              <th className="border border-slate-300 p-2">Item / Item Code</th>
                                              <th className="border border-slate-300 p-2">Item Description</th>
                                              <th className="border border-slate-300 p-2">UOM</th>
                                              <th className="border border-slate-300 p-2">Sub Inventory</th>
                                              <th className="border border-slate-300 p-2">Item Category</th>
                                              <th className="border border-slate-300 p-2">Lot / Batch No.</th>
                                              <th className="border border-slate-300 p-2">Serial</th>
                                              <th className="border border-slate-300 p-2">Sequence # Printed Pad<br />From / To</th>
                                              <th className="border border-slate-300 p-2">Qty</th>
                                              <th className="border border-slate-300 p-2">Unit Price</th>
                                              <th className="border border-slate-300 p-2">Total Amount</th>
                                              <th className="border border-slate-300 p-2">Remark</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                        {request.items.map((item, index) => {
                                          const outstanding = Math.max(0, item.issuedQty - item.receivedQty);
                                          if (!outstanding) return null;
                                          return (
                                            <tr key={item._id}>
                                              <td className="border border-slate-300 p-2">{index + 1}</td>
                                              <td className="border border-slate-300 p-2 font-mono">{item.itemCode || '—'}</td>
                                              <td className="border border-slate-300 p-2">{item.itemDescription || '—'}</td>
                                              <td className="border border-slate-300 p-2">{item.uom || '—'}</td>
                                              <td className="border border-slate-300 p-2">Clinical Pharmacy</td>
                                              <td className="border border-slate-300 p-2">{item.itemCategory || 'Medical Supplies'}</td>
                                              <td className="border border-slate-300 p-2">
                                                <input aria-label={`${item.itemDescription} batch or lot number`} value={workflow.receipts[index].batchNumber} onChange={(event) => updateWorkflow('receipts', index, 'batchNumber', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="min-h-11 min-w-32 w-full rounded border border-slate-300 px-2 py-2" required maxLength={100} />
                                                <input aria-label={`${item.itemDescription} expiry date`} type="date" value={workflow.receipts[index].expiryDate} onChange={(event) => updateWorkflow('receipts', index, 'expiryDate', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="mt-1 min-h-11 min-w-32 w-full rounded border border-slate-300 px-2 py-2" required />
                                              </td>
                                              <td className="border border-slate-300 p-2"><input value={workflow.receipts[index].serialNumber} onChange={(event) => updateWorkflow('receipts', index, 'serialNumber', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="min-h-11 min-w-24 w-full rounded border border-slate-300 px-2 py-2" maxLength={100} /></td>
                                              <td className="border border-slate-300 p-2"><span>— / —</span></td>
                                              <td className="border border-slate-300 p-2"><input type="number" min="0.001" max={outstanding} step="any" value={workflow.receipts[index].quantity} onChange={(event) => updateWorkflow('receipts', index, 'quantity', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="min-h-11 min-w-24 w-full rounded border border-slate-300 px-2 py-2" required /></td>
                                              <td className="border border-slate-300 p-2"><input type="number" min="0" step="0.01" value={workflow.receipts[index].unitPrice} onChange={(event) => updateWorkflow('receipts', index, 'unitPrice', event.target.value)} style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="min-h-11 min-w-28 w-full rounded border border-slate-300 px-2 py-2" required /></td>
                                              <td className="border border-slate-300 p-2 font-bold">{((Number(workflow.receipts[index].quantity) || 0) * (Number(workflow.receipts[index].unitPrice) || 0)).toFixed(2)} ETB</td>
                                              <td className="border border-slate-300 p-2"><input value="" readOnly placeholder="—" style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' }} className="min-h-11 min-w-32 w-full rounded border border-slate-300 px-2 py-2" /></td>
                                            </tr>
                                          );
                                        })}
                                          </tbody>
                                        </table>
                                      </div>
                                      <button type="button" disabled={processing} onClick={() => void submitWorkflow(request._id, 'receive', { model22Reference: request.model22Reference, items: workflow.receipts.filter((item) => item.quantity > 0) }, 'Receipt confirmed and stock updated.')} className="rounded bg-emerald-700 px-3 py-2 font-bold text-white disabled:opacity-50">Confirm Receipt &amp; Update Inventory</button>
                                    </section>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  }) : <tr><td colSpan="8" className="p-8 text-center text-slate-500"><FileText className="mx-auto mb-2 h-6 w-6 text-slate-300" />No store requisitions have been submitted yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}

function StatusBadge({ status }) {
  const Icon = status === 'Received' ? CheckCircle2 : status === 'Pending Approval' ? Clock : FileText;
  return <span className={`inline-flex w-max items-center gap-1 rounded-full px-2.5 py-1 font-bold ${statusClassNames[status] || 'bg-slate-100 text-slate-700'}`}><Icon className="h-3.5 w-3.5" />{status || 'Unknown'}</span>;
}
