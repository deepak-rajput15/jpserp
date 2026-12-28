import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient, DepartmentCode, RoleTier, CategoryGroup, PartyRole } from '@prisma/client';
import { KEY_CATEGORIES, DEPARTMENT_LABELS } from '@jps/shared';
import { DEFAULT_COMPANY_SEED } from '../src/routes/company.js';
import { seedWipAndFgFromExcels } from './seedWipFg.js';

const prisma = new PrismaClient();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedDataPath = path.join(__dirname, 'seed-data.json');

interface SeedFile {
  parties: Array<{
    partyCode: string;
    name: string;
    roles: PartyRole[];
    linerSpecs: Array<{
      sizeLabel: string;
      material: string;
      weightGms: number;
      orderBufferKg: number;
    }>;
  }>;
  items: Array<{
    categoryCode: string;
    skuCode: string;
    displayName: string;
    aliases?: string[];
    baseUom: string;
    secondaryUom?: string;
    attributes: Record<string, unknown>;
    openingStock?: {
      grossKg: number;
      coreKg: number;
      netKg: number;
      mtr: number;
      nosRolls: number;
    };
  }>;
}

async function main() {
  console.log('1. Seeding 6 Factory Departments...');
  const deptMap = new Map<DepartmentCode, string>();
  for (const [code, name] of Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>) {
    const dept = await prisma.department.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
    deptMap.set(code, dept.id);
  }

  console.log('2. Seeding 3-Tier Starter Users (Owner, Store Manager, Operator)...');
  const defaultPassHash = await bcrypt.hash('Jps@1234', 10);
  const starterUsers: Array<{
    empCode: string;
    name: string;
    phone: string;
    email: string;
    tier: RoleTier;
    dept: DepartmentCode;
    canViewRates: boolean;
  }> = [
    {
      empCode: 'OWN001',
      name: 'Manoj Admin (Owner)',
      phone: '9999000001',
      email: 'owner@jpserp.local',
      tier: 'TIER_1',
      dept: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    },
    {
      empCode: 'MGR001',
      name: 'Ramesh Store Manager',
      phone: '9999000002',
      email: 'store.mgr@jpserp.local',
      tier: 'TIER_2',
      dept: 'STORE',
      canViewRates: false,
    },
    {
      empCode: 'MGR002',
      name: 'Suresh Accounts Manager',
      phone: '9999000003',
      email: 'accounts.mgr@jpserp.local',
      tier: 'TIER_2',
      dept: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    },
    {
      empCode: 'OPR001',
      name: 'Vikram Store Operator',
      phone: '9999000004',
      email: 'operator@jpserp.local',
      tier: 'TIER_3',
      dept: 'STORE',
      canViewRates: false,
    },
    {
      empCode: 'MGR003',
      name: 'Deepak Loom Supervisor',
      phone: '9999000005',
      email: 'loom.mgr@jpserp.local',
      tier: 'TIER_2',
      dept: 'EXTRUSION_LOOMS',
      canViewRates: false,
    },
    {
      empCode: 'MGR004',
      name: 'Pankaj Lamination Supervisor',
      phone: '9999000006',
      email: 'lam.mgr@jpserp.local',
      tier: 'TIER_2',
      dept: 'LAMINATION_PRINTING',
      canViewRates: false,
    },
    {
      empCode: 'OPR002',
      name: 'Anil Loom Operator',
      phone: '9999000007',
      email: 'loom.opr@jpserp.local',
      tier: 'TIER_3',
      dept: 'EXTRUSION_LOOMS',
      canViewRates: false,
    },
    {
      empCode: 'OPR003',
      name: 'Sunil Dispatch Clerk',
      phone: '9999000008',
      email: 'dispatch@jpserp.local',
      tier: 'TIER_3',
      dept: 'DISPATCH',
      canViewRates: false,
    },
  ];

  for (const u of starterUsers) {
    await prisma.user.upsert({
      where: { empCode: u.empCode },
      update: {
        name: u.name,
        tier: u.tier,
        departmentId: deptMap.get(u.dept)!,
        canViewRates: u.canViewRates,
      },
      create: {
        empCode: u.empCode,
        name: u.name,
        phone: u.phone,
        email: u.email,
        passwordHash: defaultPassHash,
        tier: u.tier,
        departmentId: deptMap.get(u.dept)!,
        canViewRates: u.canViewRates,
      },
    });
  }

  console.log('3. Seeding all 21 KEY Categories...');
  const catMap = new Map<string, string>();
  for (const cat of KEY_CATEGORIES) {
    const row = await prisma.category.upsert({
      where: { code: cat.code },
      update: {
        keyNumber: cat.keyNumber,
        name: cat.name,
        group: cat.group as CategoryGroup,
        stockShortCodes: cat.stockShortCodes,
        baseUom: cat.baseUom,
        secondaryUom: cat.secondaryUom ?? null,
      },
      create: {
        keyNumber: cat.keyNumber,
        code: cat.code,
        name: cat.name,
        group: cat.group as CategoryGroup,
        stockShortCodes: cat.stockShortCodes,
        baseUom: cat.baseUom,
        secondaryUom: cat.secondaryUom ?? null,
      },
    });
    catMap.set(cat.code, row.id);
  }

  console.log('4. Seeding Parties, Liner Specs & Master Items from MANOJ FILE.xlsx...');
  const raw = fs.readFileSync(seedDataPath, 'utf-8');
  const seedData: SeedFile = JSON.parse(raw);

  for (const p of seedData.parties) {
    const party = await prisma.party.upsert({
      where: { partyCode: p.partyCode },
      update: { name: p.name, roles: p.roles },
      create: {
        partyCode: p.partyCode,
        name: p.name,
        roles: p.roles,
      },
    });
    for (const ls of p.linerSpecs) {
      await prisma.linerSpec.upsert({
        where: { partyId_sizeLabel: { partyId: party.id, sizeLabel: ls.sizeLabel } },
        update: { material: ls.material, weightGms: ls.weightGms },
        create: {
          partyId: party.id,
          sizeLabel: ls.sizeLabel,
          material: ls.material,
          weightGms: ls.weightGms,
          orderBufferKg: ls.orderBufferKg,
        },
      });
    }
  }

  let stockCount = 0;
  for (const item of seedData.items) {
    const categoryId = catMap.get(item.categoryCode);
    if (!categoryId) continue;

    const upserted = await prisma.item.upsert({
      where: { skuCode: item.skuCode },
      update: {
        displayName: item.displayName,
        aliases: item.aliases ?? [],
        attributes: item.attributes as object,
      },
      create: {
        categoryId,
        skuCode: item.skuCode,
        displayName: item.displayName,
        aliases: item.aliases ?? [],
        baseUom: item.baseUom,
        secondaryUom: item.secondaryUom ?? null,
        attributes: item.attributes as object,
      },
    });

    if (item.openingStock) {
      stockCount++;
      await prisma.openingStock.upsert({
        where: { itemId: upserted.id },
        update: {
          grossKg: item.openingStock.grossKg,
          coreKg: item.openingStock.coreKg,
          netKg: item.openingStock.netKg,
          mtr: item.openingStock.mtr,
          nosRolls: item.openingStock.nosRolls,
          source: 'EXCEL_SEED',
        },
        create: {
          itemId: upserted.id,
          grossKg: item.openingStock.grossKg,
          coreKg: item.openingStock.coreKg,
          netKg: item.openingStock.netKg,
          mtr: item.openingStock.mtr,
          nosRolls: item.openingStock.nosRolls,
          source: 'EXCEL_SEED',
        },
      });
    }
  }

  console.log('5. Seeding Starter Masters for remaining 14 KEY modules, Party Contacts & Vendor Rates...');
  const starterCategoryItems: Array<{
    categoryCode: string;
    skuCode: string;
    displayName: string;
    baseUom: string;
    secondaryUom?: string;
    attributes: Record<string, unknown>;
  }> = [
    { categoryCode: 'THREAD', skuCode: 'THR-PP-840D-WHT', displayName: 'PP Stitching Thread 840D White', baseUom: 'KG', secondaryUom: 'CONE', attributes: { colour: 'White', denier: '840D' } },
    { categoryCode: 'THREAD', skuCode: 'THR-PP-840D-RED', displayName: 'PP Stitching Thread 840D Red', baseUom: 'KG', secondaryUom: 'CONE', attributes: { colour: 'Red', denier: '840D' } },
    { categoryCode: 'NIVAD', skuCode: 'NVD-25MM-WHT', displayName: 'Nivad Patti 25mm White', baseUom: 'KG', secondaryUom: 'ROLL', attributes: { widthMm: 25, colour: 'White' } },
    { categoryCode: 'NIVAD', skuCode: 'NVD-38MM-BLK', displayName: 'Nivad Patti 38mm Black', baseUom: 'KG', secondaryUom: 'ROLL', attributes: { widthMm: 38, colour: 'Black' } },
    { categoryCode: 'TAPES_STRIPS', skuCode: 'TPE-PP-1000D-WHT', displayName: 'PP Extruded Tape 1000D White', baseUom: 'KG', secondaryUom: 'BOBBIN', attributes: { polymer: 'PP', denier: 1000, colour: 'White' } },
    { categoryCode: 'TAPES_STRIPS', skuCode: 'TPE-HD-900D-WHT', displayName: 'HD Extruded Tape 900D White', baseUom: 'KG', secondaryUom: 'BOBBIN', attributes: { polymer: 'HD', denier: 900, colour: 'White' } },
    { categoryCode: 'LAMINATED_FABRIC_PARTY_KP', skuCode: 'LFKP-20PP-100BRN', displayName: '20 PP Fabric + Party 100G Brown KP', baseUom: 'KG', secondaryUom: 'ROLL', attributes: { partyName: 'PARTY KP', fabricSpec: '20 PP 3.6 WHITE', paperSpec: '100G BROWN' } },
    { categoryCode: 'LAMINATION_ON_KP', skuCode: 'LOKP-45IN-100G-20GSM', displayName: '45" 100G Kraft Paper 20 GSM Coating', baseUom: 'KG', secondaryUom: 'ROLL', attributes: { paperSizeInch: 45, coatingGsm: 20 } },
    { categoryCode: 'WASTAGE', skuCode: 'WST-FILM-BOPP', displayName: 'Film Wastage (BOPP Reject/Trim)', baseUom: 'KG', attributes: { wastageType: 'FILM WASTAGE', reprocessable: 'NO' } },
    { categoryCode: 'WASTAGE', skuCode: 'WST-FAB-REPROC', displayName: 'Fabric Loom Wastage (Reprocessable)', baseUom: 'KG', attributes: { wastageType: 'FABRIC WASTAGE', reprocessable: 'YES' } },
    { categoryCode: 'WASTAGE', skuCode: 'WST-PPR-CUT', displayName: 'Paper Cutting & Trim Wastage', baseUom: 'KG', attributes: { wastageType: 'PAPER CUTTING', reprocessable: 'NO' } },
    { categoryCode: 'UNLAM_FABRIC_PURCHASE', skuCode: 'UFP-20-PP3_6-WHT-T', displayName: '20 PP 3.6 WHITE TUBE (Purchased)', baseUom: 'KG', secondaryUom: 'MTR', attributes: { widthInch: 20, polymer: 'PP', denierWeight: 3.6, styleColor: 'WHITE', form: 'TUBE' } },
    { categoryCode: 'LAM_FABRIC', skuCode: 'LF-19-PP20-WHT', displayName: '19" PP White Lam Fabric (20 GSM Coat)', baseUom: 'KG', secondaryUom: 'MTR', attributes: { widthInch: 19, polymer: 'PP', coatingGsm: 20, colour: 'WHITE' } },
    { categoryCode: 'LAM_FABRIC', skuCode: 'LF-24-HD22-WHT', displayName: '24" HD White Lam Fabric (22 GSM Coat)', baseUom: 'KG', secondaryUom: 'MTR', attributes: { widthInch: 24, polymer: 'HD', coatingGsm: 22, colour: 'WHITE' } },
    { categoryCode: 'FILM_LAM_FABRIC', skuCode: 'FLF-MATT-19-GEN', displayName: 'Matt BOPP + 19" PP Lam Fabric', baseUom: 'KG', secondaryUom: 'MTR', attributes: { filmType: 'MATT BOPP', widthInch: 19, jobName: 'GENERAL' } },
    { categoryCode: 'FILM_LAM_FABRIC', skuCode: 'FLF-GLOSS-20-KAKU', displayName: 'Glossy BOPP + 20" PP (Film Kaku Ji)', baseUom: 'KG', secondaryUom: 'MTR', attributes: { filmType: 'GLOSSY BOPP', widthInch: 20, jobName: 'FILM KAKU JI' } },
    { categoryCode: 'FILM_LAM_FABRIC', skuCode: 'FLF-GLOSS-20-VIPIN', displayName: 'Glossy BOPP + 20" PP (Film Vipin Ji)', baseUom: 'KG', secondaryUom: 'MTR', attributes: { filmType: 'GLOSSY BOPP', widthInch: 20, jobName: 'FILM VIPIN JI' } },
    { categoryCode: 'PAPER_LAM_FABRIC', skuCode: 'PLF-BRN-20-100G', displayName: 'Brown Kraft 100G + 20" PP Lam Fabric', baseUom: 'KG', secondaryUom: 'MTR', attributes: { paperColour: 'Brown', widthInch: 20, paperGauge: 100 } },
    { categoryCode: 'UNLAM_BAGS', skuCode: 'BN-PWU-TSS', displayName: 'PP White Unlam Tube Bag 20"x34" (75g)', baseUom: 'PCS', secondaryUom: 'KG', attributes: { bagSize: '20" x 34"', bagWeightGms: 75, defineCode: 'BN-PWU-TSS' } },
    { categoryCode: 'LAM_BAGS', skuCode: 'BN-PWL-TSS', displayName: 'PP White Lam Tube Bag 20"x34" (85g)', baseUom: 'PCS', secondaryUom: 'KG', attributes: { bagSize: '20" x 34"', bagWeightGms: 85, defineCode: 'BN-PWL-TSS' } },
    { categoryCode: 'FILM_BAGS', skuCode: 'BF-PWL-TSS', displayName: 'BOPP Film Lam PP White Bag 19"x32" (110g)', baseUom: 'PCS', secondaryUom: 'KG', attributes: { bagSize: '19" x 32"', bagWeightGms: 110, defineCode: 'BF-PWL-TSS' } },
    { categoryCode: 'KP_LAM_BAGS', skuCode: 'BB-PWL-PSS', displayName: 'Kraft Paper Lam Pinch Bottom Bag 24"x40" (140g)', baseUom: 'PCS', secondaryUom: 'KG', attributes: { bagSize: '24" x 40"', bagWeightGms: 140, defineCode: 'BB-PWL-PSS' } },
  ];

  for (const sItem of starterCategoryItems) {
    const categoryId = catMap.get(sItem.categoryCode);
    if (!categoryId) continue;
    await prisma.item.upsert({
      where: { skuCode: sItem.skuCode },
      update: { displayName: sItem.displayName, attributes: sItem.attributes as object },
      create: {
        categoryId,
        skuCode: sItem.skuCode,
        displayName: sItem.displayName,
        baseUom: sItem.baseUom,
        secondaryUom: sItem.secondaryUom ?? null,
        attributes: sItem.attributes as object,
      },
    });
  }

  // Full Party Addresses, Pincodes, GSTINs, Emails & Contacts + sample Vendor Rates
  const partyDetails: Record<
    string,
    {
      address: string;
      city: string;
      state: string;
      pincode: string;
      gstin: string;
      email: string;
      contact: string;
      phone: string;
    }
  > = {
    ADANI: {
      address: 'Shantigram, Near Vaishnodevi Circle, SG Highway',
      city: 'Ahmedabad',
      state: 'Gujarat',
      pincode: '382421',
      gstin: '24AAACA3994L1Z9',
      email: 'packaging.procurement@adaniwilmar.in',
      contact: 'Purchase Desk (Adani)',
      phone: '9825001101',
    },
    GULSHAN: {
      address: 'G-81, Preet Vihar / Jansath Road Industrial Area',
      city: 'Muzaffarnagar',
      state: 'Uttar Pradesh',
      pincode: '251001',
      gstin: '09AAACG2041H1Z5',
      email: 'stores@gulshanpolyols.com',
      contact: 'Rakesh Sharma',
      phone: '9837002202',
    },
    MERINO: {
      address: 'Village Achheja, Delhi-Hapur Road',
      city: 'Hapur',
      state: 'Uttar Pradesh',
      pincode: '245101',
      gstin: '09AAACM4129R1Z2',
      email: 'packaging@merinoindustries.com',
      contact: 'Packaging Team',
      phone: '9811003303',
    },
    IFFCO: {
      address: 'IFFCO Sadan, C-1 District Centre, Saket',
      city: 'New Delhi',
      state: 'Delhi',
      pincode: '110017',
      gstin: '07AAACI0112A1Z8',
      email: 'bags.procurement@iffco.in',
      contact: 'Procurement Cell',
      phone: '9810004404',
    },
    SAKATA: {
      address: 'Plot SP-46, RIICO Industrial Area, Khushkhera',
      city: 'Bhiwadi',
      state: 'Rajasthan',
      pincode: '301707',
      gstin: '08AAACS4521D1Z4',
      email: 'ashish.kumar@sakataindia.com',
      contact: 'MR VIKRANT GOLA',
      phone: '9829005505',
    },
    TOYO: {
      address: 'Plot 29, Ecotech III, Udyog Kendra',
      city: 'Greater Noida',
      state: 'Uttar Pradesh',
      pincode: '201306',
      gstin: '09AAACT5510M1Z1',
      email: 'orders.north@toyoinkindia.com',
      contact: 'Toyo Inks Desk',
      phone: '9818006606',
    },
    UFLEX: {
      address: 'A-107, Sector-4, Industrial Area',
      city: 'Noida',
      state: 'Uttar Pradesh',
      pincode: '201301',
      gstin: '09AAACU1412P1Z6',
      email: 'chemicals@uflexltd.com',
      contact: 'Uflex Chemicals',
      phone: '9811007707',
    },
    ALOK: {
      address: 'Survey No. 17/5/1, Village Rakholi',
      city: 'Silvassa',
      state: 'DNH & DD',
      pincode: '396230',
      gstin: '26AAACA7812E1Z3',
      email: 'sales@alokmasterbatches.com',
      contact: 'Alok Masterbatch',
      phone: '9824008808',
    },
    CALCO: {
      address: 'Plot 14, HSIIDC Industrial Estate, Kundli',
      city: 'Sonipat',
      state: 'Haryana',
      pincode: '131028',
      gstin: '06AAACC4412B1Z7',
      email: 'orders@calcomasterbatch.in',
      contact: 'Rajeev Gupta',
      phone: '9812009909',
    },
    'BD PLASTO': {
      address: 'Plot C-42, MIDC Industrial Area, Taloja',
      city: 'Navi Mumbai',
      state: 'Maharashtra',
      pincode: '410208',
      gstin: '27AAACB3920K1Z0',
      email: 'info@bdplasto.com',
      contact: 'Nitin Mehta',
      phone: '9820010101',
    },
    HTI: {
      address: 'Plot 88, Sector-59, Industrial Estate',
      city: 'Faridabad',
      state: 'Haryana',
      pincode: '121004',
      gstin: '06AAACH8812G1Z2',
      email: 'dispatch@htiinks.com',
      contact: 'Sandeep Verma',
      phone: '9811223344',
    },
  };

  for (const [pname, info] of Object.entries(partyDetails)) {
    const party = await prisma.party.findFirst({ where: { name: pname }, include: { contacts: true } });
    if (!party) continue;
    await prisma.party.update({
      where: { id: party.id },
      data: {
        address: info.address,
        city: info.city,
        state: info.state,
        pincode: info.pincode,
        gstin: info.gstin,
        email: info.email,
      },
    });
    if (party.contacts.length === 0) {
      await prisma.partyContact.create({
        data: {
          partyId: party.id,
          name: info.contact,
          phone: info.phone,
          email: info.email,
          designation: 'Primary',
          isPrimary: true,
        },
      });
    } else {
      await prisma.partyContact.update({
        where: { id: party.contacts[0].id },
        data: { name: info.contact, phone: info.phone, email: info.email },
      });
    }
  }

  // Sample Vendor Rates for Tier 1 / Accounts rate visibility test
  const sampleRates: Array<{ partyName: string; skuPrefix: string; rate: number }> = [
    { partyName: 'UFLEX', skuPrefix: 'INK-UFLEX-HS_WHITE', rate: 265 },
    { partyName: 'TOYO', skuPrefix: 'INK-TOYO-RED', rate: 310 },
    { partyName: 'SAKATA', skuPrefix: 'INK-SAKATA-MEDIUM', rate: 240 },
    { partyName: 'ALOK', skuPrefix: 'GR-ALOK', rate: 74 },
  ];
  for (const sr of sampleRates) {
    const party = await prisma.party.findFirst({ where: { name: sr.partyName } });
    const item = await prisma.item.findFirst({ where: { skuCode: { startsWith: sr.skuPrefix } } });
    if (party && item) {
      await prisma.itemVendorRate.upsert({
        where: { partyId_itemId: { partyId: party.id, itemId: item.id } },
        update: { ratePerUnit: sr.rate },
        create: { partyId: party.id, itemId: item.id, ratePerUnit: sr.rate, uom: 'KG', remarks: 'Baseline Rate' },
      });
    }
  }

  console.log('6. Initializing Module 2 StockUnits & Opening Ledger entries...');
  const owner = await prisma.user.findUnique({ where: { empCode: 'OWN001' } });
  const allOpenings = await prisma.openingStock.findMany({
    where: { netKg: { gt: 0 } },
    include: { item: true },
  });

  let createdUnits = 0;
  for (const os of allOpenings) {
    const rollNo = `OP-${os.item.skuCode}`.slice(0, 75);
    const existingUnit = await prisma.stockUnit.findUnique({ where: { rollNo } });
    if (!existingUnit) {
      createdUnits++;
      const unit = await prisma.stockUnit.create({
        data: {
          rollNo,
          itemId: os.itemId,
          companyName: 'OPENING BALANCE',
          grossKg: os.grossKg,
          coreKg: os.coreKg,
          initialNetKg: os.netKg,
          remainingNetKg: os.netKg,
          initialMtr: os.mtr,
          remainingMtr: os.mtr,
          initialNos: os.nosRolls > 0 ? os.nosRolls : 1,
          remainingNos: os.nosRolls > 0 ? os.nosRolls : 1,
          mtrMode: 'MANUAL',
          balanceRoll: true,
          status: 'IN_STOCK',
          isOpening: true,
        },
      });
      await prisma.stockLedger.create({
        data: {
          movementType: 'OPENING',
          itemId: os.itemId,
          stockUnitId: unit.id,
          grossKg: os.grossKg,
          coreKg: os.coreKg,
          deltaNetKg: os.netKg,
          closingNetKg: os.netKg,
          deltaMtr: os.mtr,
          closingMtr: os.mtr,
          deltaNos: os.nosRolls > 0 ? os.nosRolls : 1,
          closingNos: os.nosRolls > 0 ? os.nosRolls : 1,
          balanceRoll: true,
          remarks: 'Initial Excel Opening Stock Carry Forward',
          createdById: owner?.id ?? null,
        },
      });
    }
  }

  console.log('7. Seeding Default JPS Company Profile & Reference Purchase Orders...');
  await prisma.companyProfile.upsert({
    where: { code: 'DEFAULT' },
    update: {},
    create: DEFAULT_COMPANY_SEED,
  });

  const sakataParty = await prisma.party.findFirst({ where: { name: 'SAKATA' } });
  const alokParty = await prisma.party.findFirst({ where: { name: 'ALOK' } });
  const toyoParty = await prisma.party.findFirst({ where: { name: 'TOYO' } });
  const mgr1 = await prisma.user.findUnique({ where: { empCode: 'MGR001' } });
  const mgr4 = await prisma.user.findUnique({ where: { empCode: 'MGR004' } });

  const inkItems = await prisma.item.findMany({
    where: { category: { code: 'INK' } },
    take: 5,
    orderBy: { skuCode: 'asc' },
  });
  const granItem = await prisma.item.findFirst({
    where: { category: { code: 'PLASTIC_GRANULES' } },
  });

  if (sakataParty && inkItems.length >= 3) {
    const revexData = {
      supplierContactName: 'MR VIKRANT GOLA',
      supplierPhone: '9829005505',
      supplierEmail: 'ashish.kumar@sakataindia.com',
      supplierGstin: '08AAACS4521D1Z4',
      supplierAddress: 'Plot SP-46, RIICO Industrial Area, Khushkhera, Bhiwadi, Rajasthan, PIN 301707',
      paymentTerms: '30 Days from Delivery / Invoice',
      freightTerms: 'FOR Factory Gate (Bhiwadi)',
      gstType: 'INTRA',
      termsAndConditions: DEFAULT_COMPANY_SEED.defaultPoTerms,
    };
    const existingRevex = await prisma.purchaseOrder.findUnique({ where: { poNumber: 'REVEX 12' } });
    if (existingRevex) {
      await prisma.purchaseOrder.update({ where: { id: existingRevex.id }, data: revexData });
      await prisma.purchaseOrderItem.updateMany({
        where: { poId: existingRevex.id, hsnCode: null },
        data: { hsnCode: '3215', gstRate: 18 },
      });
    } else {
      await prisma.purchaseOrder.create({
        data: {
          poNumber: 'REVEX 12',
          poDate: new Date('2024-11-14'),
          expectedDeliveryDate: new Date('2024-11-21'),
          concernedDepartment: 'LAMINATION_PRINTING',
          supplierId: sakataParty.id,
          ...revexData,
          queryContactName: 'Mr. Akash Sharma',
          queryContactPhone: '9871541751',
          status: 'RELEASED',
          requestedById: mgr4?.id ?? owner?.id,
          approvedById: owner?.id,
          approvedAt: new Date('2024-11-14'),
          sentById: mgr1?.id ?? owner?.id,
          sentAt: new Date('2024-11-14'),
          items: {
            create: [
              { sNo: 1, itemId: inkItems[0].id, descriptionOverride: 'LAMITOP ARSR BLUE 800 R 15', hsnCode: '3215', pricingMode: 'BLANK', unitPrice: null, gstRate: 18, priceSourceNote: 'Blank (Open Rate)', orderedQty: 2, uom: 'NOS', pendingQty: 2 },
              { sNo: 2, itemId: inkItems[1].id, descriptionOverride: 'LAMITOP ARSR ORANGE 303 PR - 15', hsnCode: '3215', pricingMode: 'BLANK', unitPrice: null, gstRate: 18, priceSourceNote: 'Blank (Open Rate)', orderedQty: 1, uom: 'NOS', pendingQty: 1 },
              { sNo: 3, itemId: inkItems[2].id, descriptionOverride: 'LAMITOP ARSR WHITE 110 PR 2B PR-19', hsnCode: '3215', pricingMode: 'BLANK', unitPrice: null, gstRate: 18, priceSourceNote: 'Blank (Open Rate)', orderedQty: 10, uom: 'NOS', pendingQty: 10 },
            ],
          },
        },
      });
    }
  }

  if (alokParty && granItem) {
    const alokData = {
      supplierContactName: 'Alok Masterbatch',
      supplierPhone: '9824008808',
      supplierEmail: 'sales@alokmasterbatches.com',
      supplierGstin: '26AAACA7812E1Z3',
      supplierAddress: 'Survey No. 17/5/1, Village Rakholi, Silvassa, DNH & DD, PIN 396230',
      paymentTerms: '30 Days Against Tax Invoice & LR',
      freightTerms: 'Ex-Works / To-Pay Transport',
      gstType: 'INTER',
      termsAndConditions: DEFAULT_COMPANY_SEED.defaultPoTerms,
    };
    const existing13 = await prisma.purchaseOrder.findUnique({ where: { poNumber: 'PO-24-25-013' } });
    if (existing13) {
      await prisma.purchaseOrder.update({ where: { id: existing13.id }, data: alokData });
      await prisma.purchaseOrderItem.updateMany({
        where: { poId: existing13.id, hsnCode: null },
        data: { hsnCode: '3901', gstRate: 18 },
      });
    } else {
      await prisma.purchaseOrder.create({
        data: {
          poNumber: 'PO-24-25-013',
          concernedDepartment: 'EXTRUSION_LOOMS',
          supplierId: alokParty.id,
          ...alokData,
          queryContactName: 'Ramesh Store Manager',
          queryContactPhone: '9999000002',
          status: 'PENDING_APPROVAL',
          requestedById: mgr1?.id ?? owner?.id,
          items: {
            create: [
              { sNo: 1, itemId: granItem.id, hsnCode: '3901', pricingMode: 'JPS_DECIDED', unitPrice: 74, gstRate: 18, priceSourceNote: 'JPS Decided Price', orderedQty: 2000, uom: 'KG', pendingQty: 2000, tolerance: '±5%' },
            ],
          },
        },
      });
    }
  }

  if (toyoParty && inkItems.length >= 4) {
    const toyoData = {
      supplierContactName: 'Toyo Inks Desk',
      supplierPhone: '9818006606',
      supplierEmail: 'orders.north@toyoinkindia.com',
      supplierGstin: '09AAACT5510M1Z1',
      supplierAddress: 'Plot 29, Ecotech III, Udyog Kendra, Greater Noida, Uttar Pradesh, PIN 201306',
      paymentTerms: '30 Days from GRN',
      freightTerms: 'FOR Factory Gate (Bhiwadi)',
      gstType: 'INTER',
      termsAndConditions: DEFAULT_COMPANY_SEED.defaultPoTerms,
    };
    const existing14 = await prisma.purchaseOrder.findUnique({ where: { poNumber: 'PO-24-25-014' } });
    if (existing14) {
      await prisma.purchaseOrder.update({ where: { id: existing14.id }, data: toyoData });
      await prisma.purchaseOrderItem.updateMany({
        where: { poId: existing14.id, hsnCode: null },
        data: { hsnCode: '3215', gstRate: 18 },
      });
    } else {
      await prisma.purchaseOrder.create({
        data: {
          poNumber: 'PO-24-25-014',
          concernedDepartment: 'LAMINATION_PRINTING',
          supplierId: toyoParty.id,
          ...toyoData,
          queryContactName: 'Pankaj Lamination Supervisor',
          queryContactPhone: '9999000006',
          status: 'APPROVED_TO_SEND',
          amendmentNote: 'OK by Tier 1 — qty approved for immediate dispatch',
          requestedById: mgr4?.id ?? owner?.id,
          approvedById: owner?.id,
          approvedAt: new Date(),
          items: {
            create: [
              { sNo: 1, itemId: inkItems[3].id, hsnCode: '3215', pricingMode: 'LAST_PURCHASE', unitPrice: 310, gstRate: 18, priceSourceNote: 'As per Last Purchase', orderedQty: 5, uom: 'NOS', pendingQty: 5 },
            ],
          },
        },
      });
    }
  }

  // ---- 8. Seeding Sample Module 5 FG Bag Bales, Conversion Run & Dispatch Challan ----
  const opr3 = await prisma.user.findUnique({ where: { empCode: 'OPR003' } });
  const dispatchActorId = opr3?.id ?? owner?.id;
  const unlamBagItem = await prisma.item.findUnique({ where: { skuCode: 'BN-PWU-TSS' } });
  const lamBagItem = await prisma.item.findUnique({ where: { skuCode: 'BN-PWL-TSS' } });
  const filmBagItem = await prisma.item.findUnique({ where: { skuCode: 'BF-PWL-TSS' } });
  const customerParty = await prisma.party.findFirst({
    where: { roles: { has: 'CUSTOMER' }, isActive: true },
    orderBy: { name: 'asc' },
  });
  const sampleFabricUnit = await prisma.stockUnit.findFirst({
    where: { status: { in: ['IN_STOCK', 'PARTIAL'] }, item: { category: { code: 'UNLAM_FABRIC' } } },
  });

  if (unlamBagItem && sampleFabricUnit && dispatchActorId) {
    const existingRun = await prisma.bagConversionRun.findUnique({ where: { runCode: 'BG-2411-1001' } });
    if (!existingRun) {
      let bale1 = await prisma.stockUnit.findUnique({ where: { rollNo: 'BL-2412-1001' } });
      if (!bale1) {
        bale1 = await prisma.stockUnit.create({
          data: {
            rollNo: 'BL-2412-1001',
            itemId: unlamBagItem.id,
            vendorId: customerParty?.id ?? null,
            companyName: 'BALES:8',
            challanNo: 'BG-2411-1001',
            inwardDate: new Date('2024-12-01'),
            grossKg: 304,
            coreKg: 4,
            initialNetKg: 300,
            remainingNetKg: 300,
            initialMtr: 0,
            remainingMtr: 0,
            initialNos: 4000,
            remainingNos: 4000,
            mtrMode: 'MANUAL',
            balanceRoll: true,
            status: 'IN_STOCK',
            isOpening: false,
          },
        });
      }

      await prisma.bagConversionRun.create({
        data: {
          runCode: 'BG-2411-1001',
          runDate: new Date('2024-12-01'),
          stage: 'CUTTING',
          shift: 'DAY',
          machineNo: 'BCS-01',
          jobName: customerParty?.name ?? 'JPS STANDARD WHITE 20x34',
          partyId: customerParty?.id ?? null,
          fgItemId: unlamBagItem.id,
          fgStockUnitId: bale1.id,
          totalConsumeKg: 305,
          outputBagPcs: 4000,
          outputBales: 8,
          outputGrossKg: 304,
          outputTareKg: 4,
          outputNetKg: 300,
          avgBagWeightGms: 75,
          wastageKg: 5,
          wastageType: 'FABRIC_WASTAGE',
          remarks: 'Initial Module 5 Finishing Batch',
          createdById: dispatchActorId,
          inputs: {
            create: [{ stockUnitId: sampleFabricUnit.id, consumeKg: 305, consumeMtr: 0, consumeNos: 0 }],
          },
        },
      });
    }

    const bale1Unit = await prisma.stockUnit.findUnique({ where: { rollNo: 'BL-2412-1001' } });
    if (bale1Unit) {
      const existingBale1Ledger = await prisma.stockLedger.findFirst({
        where: { stockUnitId: bale1Unit.id, movementType: 'PRODUCTION_OUTPUT' },
      });
      if (!existingBale1Ledger) {
        await prisma.stockLedger.create({
          data: {
            movementType: 'PRODUCTION_OUTPUT',
            entryDate: new Date('2024-12-01'),
            itemId: unlamBagItem.id,
            stockUnitId: bale1Unit.id,
            vendorId: customerParty?.id ?? null,
            departmentCode: 'CUTTING_STITCHING',
            jobName: customerParty?.name ?? 'JPS STANDARD WHITE 20x34',
            usedIn: '8 Bales / 4000 PCS',
            grossKg: 304,
            coreKg: 4,
            deltaNetKg: 300,
            closingNetKg: 300,
            deltaNos: 4000,
            closingNos: 4000,
            remarks: 'Initial Module 5 Finishing Batch (BG-2411-1001)',
            createdById: dispatchActorId,
          },
        });
      }
    }
  }

  if (filmBagItem) {
    let existingBale2 = await prisma.stockUnit.findUnique({ where: { rollNo: 'BL-2412-1002' } });
    if (!existingBale2) {
      existingBale2 = await prisma.stockUnit.create({
        data: {
          rollNo: 'BL-2412-1002',
          itemId: filmBagItem.id,
          vendorId: customerParty?.id ?? null,
          companyName: 'BALES:10',
          challanNo: 'BG-2412-1002',
          inwardDate: new Date('2024-12-05'),
          grossKg: 555,
          coreKg: 5,
          initialNetKg: 550,
          remainingNetKg: 550,
          initialMtr: 0,
          remainingMtr: 0,
          initialNos: 5000,
          remainingNos: 5000,
          mtrMode: 'MANUAL',
          balanceRoll: true,
          status: 'IN_STOCK',
          isOpening: false,
        },
      });
    }
    const existingBale2Ledger = await prisma.stockLedger.findFirst({
      where: { stockUnitId: existingBale2.id, movementType: 'PRODUCTION_OUTPUT' },
    });
    if (!existingBale2Ledger) {
      await prisma.stockLedger.create({
        data: {
          movementType: 'PRODUCTION_OUTPUT',
          entryDate: new Date('2024-12-05'),
          itemId: filmBagItem.id,
          stockUnitId: existingBale2.id,
          vendorId: customerParty?.id ?? null,
          departmentCode: 'CUTTING_STITCHING',
          jobName: customerParty?.name ?? 'BOPP FILM BAG BATCH',
          usedIn: '10 Bales / 5000 PCS',
          grossKg: 555,
          coreKg: 5,
          deltaNetKg: 550,
          closingNetKg: 550,
          deltaNos: 5000,
          closingNos: 5000,
          remarks: 'Initial Module 5 Film Bag Batch (BG-2412-1002)',
          createdById: dispatchActorId ?? null,
        },
      });
    }
  }

  if (customerParty && lamBagItem && dispatchActorId) {
    const existingChallan = await prisma.dispatchChallan.findUnique({ where: { challanNumber: 'DC-2412-1001' } });
    if (!existingChallan) {
      let dispatchedBale = await prisma.stockUnit.findUnique({ where: { rollNo: 'BL-2412-0999' } });
      if (!dispatchedBale) {
        dispatchedBale = await prisma.stockUnit.create({
          data: {
            rollNo: 'BL-2412-0999',
            itemId: lamBagItem.id,
            vendorId: customerParty.id,
            companyName: 'BALES:6',
            challanNo: 'BG-2411-0999',
            inwardDate: new Date('2024-11-28'),
            grossKg: 258,
            coreKg: 3,
            initialNetKg: 255,
            remainingNetKg: 0,
            initialMtr: 0,
            remainingMtr: 0,
            initialNos: 3000,
            remainingNos: 0,
            mtrMode: 'MANUAL',
            balanceRoll: false,
            status: 'CONSUMED',
            isOpening: false,
          },
        });
      }

      const customerAddr = [customerParty.address, customerParty.city, customerParty.state, customerParty.pincode]
        .filter(Boolean)
        .join(', ');

      await prisma.dispatchChallan.create({
        data: {
          challanNumber: 'DC-2412-1001',
          dispatchDate: new Date('2024-12-06'),
          customerId: customerParty.id,
          customerName: customerParty.name,
          customerGstin: customerParty.gstin,
          customerAddress: customerAddr || null,
          transporterName: 'Shree Balaji Freight Carriers',
          vehicleNo: 'RJ-02-GB-4512',
          lrNo: 'LR-8842',
          ewayBillNo: '341892004512',
          freightTerms: 'To-Pay Transport',
          totalPcs: 3000,
          totalBales: 6,
          totalNetKg: 255,
          remarks: 'Sample dispatched woven sack consignment',
          dispatchedById: dispatchActorId,
          items: {
            create: [
              {
                sNo: 1,
                stockUnitId: dispatchedBale.id,
                itemId: lamBagItem.id,
                qtyPcs: 3000,
                qtyBales: 6,
                netKg: 255,
              },
            ],
          },
        },
      });
    }
  }

  // ---- 9. Seeding Starter Support Tickets & Workflow Notifications ----
  const opr1 = await prisma.user.findUnique({ where: { empCode: 'OPR001' } });
  const mgr2 = await prisma.user.findUnique({ where: { empCode: 'MGR002' } });
  const mgr3 = await prisma.user.findUnique({ where: { empCode: 'MGR003' } });

  if (mgr1 && owner) {
    const tkt1 = await prisma.supportTicket.findUnique({ where: { ticketNumber: 'TKT-2412-1001' } });
    if (!tkt1) {
      await prisma.supportTicket.create({
        data: {
          ticketNumber: 'TKT-2412-1001',
          title: 'Urgent Tier 1 Rate Check & OK for HDPE Granules PO',
          description: 'Raw Material store needs 2000 Kg HDPE E52009 from ALOK. Kindly verify JPS Decided rate and click OK so Accounts can send PO.',
          category: 'PO_APPROVAL',
          priority: 'HIGH',
          status: 'OPEN',
          targetDepartment: 'ACCOUNTS_ADMIN',
          assignedToId: owner.id,
          relatedRefCode: 'PO-24-25-013',
          createdById: mgr1.id,
        },
      });
    }
  }

  if (opr1 && mgr1) {
    const tkt2 = await prisma.supportTicket.findUnique({ where: { ticketNumber: 'TKT-2412-1002' } });
    if (!tkt2) {
      await prisma.supportTicket.create({
        data: {
          ticketNumber: 'TKT-2412-1002',
          title: 'Sakata Yellow Ink Packing 20 X 8 Invoice Received at Gate',
          description: 'Tax Invoice received for 8 drums (160 Kg net). Verified drum weights and updated rack stock.',
          category: 'STOCK_MISMATCH',
          priority: 'MEDIUM',
          status: 'IN_PROGRESS',
          targetDepartment: 'STORE',
          assignedToId: mgr1.id,
          relatedRefCode: '-RAI/26-27/92202',
          createdById: opr1.id,
        },
      });
    }
  }

  const existingNotifCount = await prisma.notification.count();
  if (existingNotifCount === 0 && owner) {
    const starterNotifs: Array<{
      userId: string;
      type: 'PO_APPROVAL_NEEDED' | 'PO_APPROVED_TO_SEND' | 'PRODUCTION_STOCK_UPDATED';
      title: string;
      message: string;
      targetTab: string;
      entityType: string;
      refCode: string;
      createdById?: string;
    }> = [
      {
        userId: owner.id,
        type: 'PO_APPROVAL_NEEDED',
        title: 'PO PO-24-25-013 Approval Required',
        message: 'Extrusion & Looms raised PO-24-25-013 for ALOK (1 item). Tier 1 Check & Approval required.',
        targetTab: 'po',
        entityType: 'PURCHASE_ORDER',
        refCode: 'PO-24-25-013',
        createdById: mgr1?.id,
      },
    ];

    if (mgr2) {
      starterNotifs.push({
        userId: mgr2.id,
        type: 'PO_APPROVED_TO_SEND',
        title: 'PO PO-24-25-014 Approved — Ready to Send',
        message: 'Tier 1 OK completed for PO-24-25-014 (TOYO). Tier 2 can now release PO to vendor.',
        targetTab: 'po',
        entityType: 'PURCHASE_ORDER',
        refCode: 'PO-24-25-014',
        createdById: owner.id,
      });
    }

    for (const mgr of [mgr1, mgr3].filter(Boolean)) {
      starterNotifs.push({
        userId: mgr!.id,
        type: 'PRODUCTION_STOCK_UPDATED',
        title: 'Production Completed & Stock Updated (BG-2411-1001)',
        message: 'Cutting Batch packed 4,000 bags (8 bales, 300 kg net) into BL-2412-1001.',
        targetTab: 'production',
        entityType: 'PRODUCTION_JOB',
        refCode: 'BG-2411-1001',
        createdById: opr3?.id,
      });
    }

    await prisma.notification.createMany({ data: starterNotifs });
  }

  await seedWipAndFgFromExcels(prisma, catMap, owner?.id);

  console.log(`Seed complete! Parties=${seedData.parties.length}, ExcelItems=${seedData.items.length}, StarterItems=${starterCategoryItems.length}, OpeningStocks=${stockCount}, NewStockUnits=${createdUnits}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
