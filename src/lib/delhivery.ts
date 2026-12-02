const BASE_URL = process.env.DELHIVERY_API_BASE_URL || 'https://track.delhivery.com';

function getHeaders(contentType = 'application/json') {
  const token = process.env.DELHIVERY_API_TOKEN;
  if (!token) throw new Error('DELHIVERY_API_TOKEN is missing in environment variables.');
  return {
    Authorization: `Token ${token}`,
    Accept: 'application/json',
    'Content-Type': contentType,
  };
}

export interface CreateShipmentInput {
  orderNumber: string;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  paymentMode: 'Prepaid' | 'COD';
  totalAmount: number;
  codAmount: number;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  productDesc: string;
  quantity: number;
  pickupWarehouseName: string;
  shippingMode?: 'Surface' | 'Express';
}

export const delhivery = {
  async checkServiceability(pincode: string) {
    const res = await fetch(
      `${BASE_URL}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pincode)}`,
      { headers: getHeaders(), cache: 'no-store' }
    );
    if (!res.ok) throw new Error(`Delhivery serviceability HTTP ${res.status}`);
    const data = await res.json();
    const record = data?.delivery_codes?.[0]?.postal_code;
    return {
      serviceable: Boolean(record),
      codAvailable: record?.cod === 'Y',
      prepaidAvailable: record?.pre_paid === 'Y',
      city: record?.city || '',
      stateCode: record?.state_code || '',
    };
  },

  async calculateRate(params: {
    originPincode: string;
    destPincode: string;
    weightGrams: number;
    paymentMode: 'Pre-paid' | 'COD';
    codAmount?: number;
    mode?: 'S' | 'E';
  }) {
    const qs = new URLSearchParams({
      md: params.mode || 'S',
      ss: 'Delivered',
      d_pin: params.destPincode,
      o_pin: params.originPincode,
      cgm: String(Math.max(params.weightGrams, 100)),
      pt: params.paymentMode,
      cod: String(params.paymentMode === 'COD' ? params.codAmount || 0 : 0),
    });
    const res = await fetch(`${BASE_URL}/api/kinko/v1/invoice/charges/.json?${qs.toString()}`, {
      headers: getHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Delhivery rate API HTTP ${res.status}`);
    return res.json();
  },

  async createShipment(input: CreateShipmentInput) {
    if (!input.pickupWarehouseName) {
      throw new Error('Delhivery Pickup Warehouse Name is required.');
    }

    const payload = {
      shipments: [
        {
          name: input.customerName,
          add: input.address,
          pin: input.pincode,
          city: input.city,
          state: input.state,
          country: 'India',
          phone: input.phone,
          order: input.orderNumber,
          payment_mode: input.paymentMode,
          return_pin: process.env.DELHIVERY_ORIGIN_PINCODE || '',
          products_desc: input.productDesc.slice(0, 150),
          cod_amount: input.paymentMode === 'COD' ? String(input.codAmount) : '0',
          order_date: new Date().toISOString().split('T')[0],
          total_amount: String(input.totalAmount),
          quantity: String(input.quantity),
          shipment_width: String(input.widthCm),
          shipment_height: String(input.heightCm),
          shipment_length: String(input.lengthCm),
          weight: String(input.weightGrams),
          shipping_mode: input.shippingMode || 'Surface',
          address_type: 'home',
        },
      ],
      pickup_location: { name: input.pickupWarehouseName },
    };

    const body = `format=json&data=${encodeURIComponent(JSON.stringify(payload))}`;
    const res = await fetch(`${BASE_URL}/api/cmu/create.json`, {
      method: 'POST',
      headers: getHeaders('application/x-www-form-urlencoded'),
      body,
    });

    const data = await res.json();
    const pkg = data?.packages?.[0];
    if (!res.ok || !data?.success || !pkg?.waybill) {
      throw new Error(pkg?.remarks?.join(', ') || data?.rmk || 'Delhivery shipment creation failed');
    }

    return {
      awbNumber: pkg.waybill as string,
      status: pkg.status as string,
      raw: data,
    };
  },

  async getPackingSlip(awbNumber: string) {
    const res = await fetch(
      `${BASE_URL}/api/p/packing_slip?wbns=${encodeURIComponent(awbNumber)}&pdf=true`,
      { headers: getHeaders(), cache: 'no-store' }
    );
    if (!res.ok) throw new Error(`Packing slip HTTP ${res.status}`);
    const data = await res.json();
    return {
      pdfUrl: data?.packages?.[0]?.pdf_download_link || null,
      raw: data,
    };
  },

  async trackShipment(awbNumber: string) {
    const res = await fetch(
      `${BASE_URL}/api/v1/packages/json/?waybill=${encodeURIComponent(awbNumber)}`,
      { headers: getHeaders(), cache: 'no-store' }
    );
    if (!res.ok) throw new Error(`Delhivery tracking HTTP ${res.status}`);
    const data = await res.json();
    const shipment = data?.ShipmentData?.[0]?.Shipment;
    if (!shipment) return null;

    return {
      awb: shipment.AWB,
      status: shipment.Status?.Status || 'In Transit',
      scans: (shipment.Scans || []).map((s: any) => ({
        status: s.ScanDetail?.Scan || '',
        location: s.ScanDetail?.ScannedLocation || '',
        instructions: s.ScanDetail?.Instructions || '',
        timestamp: new Date(s.ScanDetail?.ScanDateTime),
      })),
    };
  },

  async cancelShipment(awbNumber: string) {
    const res = await fetch(`${BASE_URL}/api/p/edit`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ waybill: awbNumber, cancellation: 'true' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || 'Delhivery cancellation failed');
    return data;
  },
};
  
