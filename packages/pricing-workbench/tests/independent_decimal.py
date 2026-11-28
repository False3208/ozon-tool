"""Independent Decimal oracle for monetary totals, not a browser test.
Run from the project directory: python tests/independent_decimal.py
"""
from decimal import Decimal, ROUND_HALF_UP, ROUND_CEILING, getcontext
import random, json, subprocess
getcontext().prec = 60
D = lambda x: Decimal(str(x))
money = lambda x: D(x).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
rng = random.Random(941701)
cases = []
for i in range(320):
    p = dict(purchase=rng.randint(1,40000)/100, price=rng.randint(2000,140000)/100,
             currency='RUB' if i%2 else 'CNY', fx=rng.choice([11,12.5788,8.03,15.1111]),
             euroCny=8, discount=rng.choice([0,5,12.5,33.33,90]), subsidy=0, compensation=0,
             weight=rng.choice([.1,.245,.5,1.005,2,3,5,6]), length=30.3,width=11.1,height=8.4,
             battery=False,restricted=False,channel=rng.choice(['standard','economy','express']),
             freightMode='custom' if i%3 else 'rets',customBase=10.075,customKg=23.5,
             divisor=rng.choice([0,5000,6000]),weightStep=rng.choice([0,.1,.5]),minWeight=.1,
             freightExtra=2.005,freightScale=rng.choice([1,.9,1.1]),domestic=5.005,packaging=2,
             commissionMode=rng.choice(['tier','fixed']),commissionBase=rng.choice(['seller','buyer']),
             commissionLow=12,commissionMid=14.5,commissionHigh=20,
             platformRate=rng.choice([0,2]),platformMin=15,platformMax=200,contractRate=.33,
             acquiring=2,withdraw=1.5,ad=rng.choice([0,8,15]),reserve=5,extraRate=1.5,
             taxMode='manual',importTax=5.55,taxPayer=rng.choice(['seller','buyer']),
             chinaTax=2.22,taxRate=.2,labour=1.5,fixed=1.005,other=.125,feeOverrides={})
    if p['currency']=='RUB': p['price']=float(money(D(p['price'])*D(p['fx'])))
    if i%4==0: p['feeOverrides']={'销售佣金':dict(amount=11.005,currency='CNY'),'广告':dict(amount=120.005,currency='RUB')}
    # Include partial platform compensation without allowing negative buyer prices.
    list_price=D(p['price'])/(D(p['fx']) if p['currency']=='RUB' else 1)
    seller=money(list_price*(1-D(p['discount'])/100))
    if seller>20: p['subsidy'],p['compensation']=10.005,8.005
    cases.append(p)

def oracle(p):
    n=lambda k:D(p[k])
    listed=n('price')/(n('fx') if p['currency']=='RUB' else 1)
    seller_rub=money(n('price')*(1-n('discount')/100)) if p['currency']=='RUB' else None
    seller=money(seller_rub/n('fx')) if seller_rub is not None else money(listed*(1-n('discount')/100))
    if seller_rub is None: seller_rub=money(seller*n('fx'))
    buyer=money(seller-n('subsidy')); revenue=money(buyer+n('compensation'))
    if buyer<0 or revenue<=0: return None
    w=n('weight'); total_dims=sum(n(k) for k in ['length','width','height']); longest=max(n(k) for k in ['length','width','height'])
    if p['freightMode']=='custom':
        volume=n('length')*n('width')*n('height')/n('divisor') if n('divisor') else D(0)
        billable=max(w,volume,n('minWeight'))
        if n('weightStep'): billable=(billable/n('weightStep')).to_integral_value(rounding=ROUND_CEILING)*n('weightStep')
        ship=money(n('customBase')+n('customKg')*billable+n('freightExtra'))
    else:
        rub_value=seller_rub.to_integral_value(rounding=ROUND_CEILING)
        channel=p['channel']; rate={'economy':D('28.1'),'standard':D('39.3'),'express':D('50.5')}[channel]
        tiers=[
            (rub_value<=1500 and w<=D('.5') and total_dims<=90 and longest<=60,D('3.37'),rate),
            (rub_value<=1500 and D('.5')<=w<=30 and total_dims<=150 and longest<=60 and channel!='express',D('25.83'),D('28.1') if channel=='standard' else D('19.1')),
            (1501<=rub_value<=7000 and w<=2 and total_dims<=150 and longest<=60,D('17.97'),rate),
            (1501<=rub_value<=7000 and 2<=w<=30 and total_dims<=250 and longest<=150 and channel=='standard',D('40.44'),D('28.1')),
            (7001<=rub_value<=250000 and w<=5 and total_dims<=250 and longest<=150,D('24.71'),rate),
            (7001<=rub_value<=250000 and 5<=w<=30 and total_dims<=310 and longest<=150 and channel=='economy',D('69.64'),D('25.8'))]
        matched=[(base,rate) for yes,base,rate in tiers if yes]
        if not matched: return None
        base,rate=matched[0];ship=money((base+rate*w)*n('freightScale')+n('freightExtra'))
    basis=seller if p['commissionBase']=='seller' else buyer
    rub=(seller_rub if p['commissionBase']=='seller' else money(seller_rub-money(n('subsidy')*n('fx')))) if p['currency']=='RUB' else money(basis*n('fx'))
    rate=n('commissionHigh') if p['commissionMode']=='fixed' or rub>5000 else n('commissionMid') if rub>1500 else n('commissionLow')
    platform=min(max((seller_rub if p['currency']=='RUB' else seller*n('fx'))*n('platformRate')/100,n('platformMin')),n('platformMax'))/n('fx') if n('platformRate') else D(0)
    fees=[('采购成本',n('purchase')),('国内运输',n('domestic')),('运输包装',n('packaging')),('跨境运费',ship),
          ('销售佣金',basis*rate/100),('物流平台服务费',platform),('运输合同服务费',seller*n('contractRate')/100),
          ('银行收单',buyer*n('acquiring')/100),('汇兑提现准备',revenue*n('withdraw')/100),('广告',revenue*n('ad')/100),
          ('售后净损失准备',revenue*n('reserve')/100),('其他比例服务',seller*n('extraRate')/100),
          ('卖家承担进口税费',n('importTax') if p['taxPayer']=='seller' else D(0)),
          ('中国税费',n('chinaTax')+revenue*n('taxRate')/100),
          ('人工与固定分摊',n('labour')+n('fixed')),('其他单件支出',n('other'))]
    lines={}
    for key,v in fees:
        o=p['feeOverrides'].get(key)
        if o: v=D(o['amount'])/(n('fx') if o['currency']=='RUB' else 1)
        lines[key]=money(v)
    total=sum(lines.values());profit=money(revenue-total)
    return dict(seller=seller,buyer=buyer,revenue=revenue,total=total,profit=profit,lines=lines)

run=subprocess.run(['node','--experimental-strip-types','tests/evaluate-pricing.mjs'],input=json.dumps(cases),text=True,capture_output=True,check=True)
actual=json.loads(run.stdout); valid=invalid=0
for index,(p,r) in enumerate(zip(cases,actual)):
    expected=oracle(p)
    if expected is None:
        assert not r['ok'],(index,'unsupported route should fail');invalid+=1;continue
    assert r['ok'],(index,r)
    for key in ['seller','buyer','revenue','total','profit']:
        assert D(r[key])==expected[key],(index,key,r[key],str(expected[key]))
    for line in r['lines']:
        assert D(line['value'])==expected['lines'][line['name']],(index,line,expected['lines'][line['name']])
    valid+=1
print(f'Independent Decimal reconciliation passed: {valid} complete scenarios × 16 cost lines; {invalid} unsupported routes rejected.')
