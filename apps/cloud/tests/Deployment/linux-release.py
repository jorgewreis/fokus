"""Runs isolated Linux release validation locally or in GitHub Actions. Never deploys."""
import argparse,hashlib,json,os,pathlib,re,subprocess,sys,tarfile,tempfile,time
ROOT=pathlib.Path(__file__).resolve().parents[2]
sys.dont_write_bytecode=True;sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import release_resources as ownership
parser=argparse.ArgumentParser()
parser.add_argument('--image',default='fokus-law-linux-qa:20261107-node2413')
parser.add_argument('--report',type=pathlib.Path,default=ROOT/'test-results/linux-release-host')
parser.add_argument('--build',action='store_true')
parser.add_argument('--backend-only',action='store_true')
parser.add_argument('--profile',choices=['compatibility','target'],default='compatibility')
parser.add_argument('--dockerfile',type=pathlib.Path,default=ROOT/'tests/Deployment/linux-runtime/Dockerfile')
# REI-174: retenção opt-in para depuração; adiamento para a finalização coordenada da CI
# (host-browser consome o volume deste backend e é finalizado antes dele).
parser.add_argument('--keep-resources',action='store_true')
parser.add_argument('--defer-finalization',action='store_true')
args=parser.parse_args();args.report=args.report.resolve();args.report.mkdir(parents=True,exist_ok=True)
assert os.environ.get('RELEASE_DISPOSABLE_TESTS')=='1','Explicit disposable test opt-in required'
ownership.install_interrupt_handlers()
# UUID exclusivo da execução: nomeia e rotula todo contêiner, volume e rede criados.
run_id=ownership.new_run_id();tag='fokus-law-linux-'+run_id[:12]
LABELS=ownership.label_args(run_id,'backend');DOCKER=ownership.Docker()
volume=tag+'-files';network=tag+'-internal';setup=tag+'-setup';mysql=tag+'-mysql';redis=tag+'-redis';test=tag+'-tests'
profile=json.loads((ROOT/'tests/Deployment/linux-runtime/profiles.json').read_text(encoding='utf-8'))[args.profile]
MYSQL=profile['mysql_image'];REDIS=profile['redis_image']
CACHE_STORE=profile['cache_store']
assert CACHE_STORE in {'redis','database'}, 'Invalid profile cache store'
assert profile['cache_limiter']==CACHE_STORE and profile['session_driver']=='database', 'Profile cache/session mismatch'
assert all(isinstance(x,str) and re.fullmatch(r'[a-z0-9./_-]+@sha256:[0-9a-f]{64}',x) for x in [MYSQL,REDIS]), 'Reviewed official database/cache pins incomplete'
assert args.image==profile['runtime_image'], 'Runtime image differs from profile'
assert args.dockerfile.resolve()==(ROOT/profile['dockerfile']).resolve(), 'Dockerfile differs from profile'
containers=[];results=[];run_error=None;outcome=None;final=None
def run(label,command,check=True,cwd=None,env=None):
    start=time.time()
    with (args.report/(label+'.log')).open('w',encoding='utf-8') as log:
        p=subprocess.run(command,stdout=log,stderr=subprocess.STDOUT,cwd=cwd,env=env)
    results.append({'name':label,'exit_code':p.returncode,'seconds':round(time.time()-start,3)})
    (args.report/'commands.json').write_text(json.dumps(results,indent=2))
    print(label,p.returncode,flush=True)
    # Dados só fictícios: o fim do registro na tela diz a causa sem depender de baixar a evidência.
    if p.returncode:print('\n'.join((args.report/(label+'.log')).read_text(encoding='utf-8',errors='replace').splitlines()[-25:]),flush=True)
    if check and p.returncode:raise RuntimeError(label+' failed; see isolated report')
    return p.returncode
def docker(*argv):return ['docker',*argv]
def capture(*argv):return subprocess.check_output(docker(*argv),text=True)
before=capture('ps','-a','--format','{{.ID}} {{.Names}} {{.Status}}')
(args.report/'containers-before.txt').write_text(before)
sourcefiles=[os.fsdecode(x) for x in subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=ROOT).split(b'\0') if x]
sourcefiles=sorted(p for p in set(sourcefiles) if (ROOT/p).is_file() and '__pycache__' not in pathlib.PurePosixPath(p).parts)
manifest=[{'path':p,'sha256':hashlib.sha256((ROOT/p).read_bytes()).hexdigest()} for p in sourcefiles]
identity=hashlib.sha256(json.dumps([(x['path'],x['sha256']) for x in manifest],separators=(',',':')).encode()).hexdigest()
(args.report/'source-manifest.json').write_text(json.dumps({'source_sha256':identity,'files':manifest},indent=2))
(args.report/'resources.json').write_text(json.dumps({'prefix':tag,'volume':volume,'network':network,'image':args.image,'profile':args.profile,'profile_versions':profile,'mysql':MYSQL,'redis':REDIS,'source_sha256':identity,'run_id':run_id,'labels':ownership.labels(run_id,'backend'),'ledger':ownership.LEDGER,'no_host_mounts':True,'no_docker_socket':True,'test_network':'internal-only shared loopback namespace'},indent=2))
# Intenção registrada antes de qualquer criação; um relatório sem desfecho é retido.
ledger=ownership.Ledger.start(args.report,run_id,'backend','gate.json',['gate.json','commands.json','container-evidence'])
def own(kind,name,label,command):return ownership.create_resource(ledger,DOCKER,kind,name,lambda:run(label,command))
def data_mounts(name,image,extra):
    # VOLUME declarado pela imagem (dados do MySQL e do Redis) viraria volume anônimo
    # sem rótulo; cada caminho recebe um volume nomeado e rotulado desta execução.
    covered={part[4:] for item in extra for part in item.split(',') if part.startswith('dst=')}
    paths=[x for x in DOCKER.declared_volumes(image) if x not in covered];mounts=[]
    for index,path in enumerate(paths):
        data=name+'-data' if len(paths)==1 else name+'-data-'+str(index+1)
        own('volume',data,'create-'+data[len(tag)+1:],docker('volume','create',*LABELS,data))
        mounts+=['--mount','type=volume,src='+data+',dst='+path]
    return mounts
try:
    if args.build:run('build-runtime',docker('build','--tag',args.image,'--file',str(args.dockerfile),str(args.dockerfile.parent)))
    for role,image in [('mysql',MYSQL),('redis',REDIS)]:run('pull-'+role,docker('pull',image))
    run('runtime-image-identities',docker('image','inspect',args.image,MYSQL,REDIS))
    own('volume',volume,'create-volume',docker('volume','create',*LABELS,volume))
    own('network',network,'create-network',docker('network','create','--internal',*LABELS,network))
    def create(name,image,networkmode,extra=None):
        memory='1g' if image==MYSQL else ('256m' if image==REDIS else '3g')
        cpu='1' if image==REDIS else '2'
        command=docker('run','-d','--name',name,*LABELS,'--restart=no','--cpus='+cpu,'--memory='+memory,'--network',networkmode)
        if extra:command+=extra
        command+=data_mounts(name,image,extra or [])
        command+=[image]
        if image==args.image:command+=['sleep','infinity']
        # Parado no finally mesmo se a criação ficar incerta.
        containers.append(name);own('container',name,'start-'+name.rsplit('-',1)[-1],command)
    create(setup,args.image,'bridge',['--mount','type=volume,src='+volume+',dst=/work'])
    with tempfile.TemporaryDirectory(prefix='fokus-linux-input-') as temp:
        archive=pathlib.Path(temp)/'source.tar'
        history=pathlib.Path(temp)/'history.bundle'
        # A worktree's .git is a host-specific pointer. Export complete history so
        # the isolated runtime can archive the reviewed baseline without reading
        # a host path or inheriting host Git configuration.
        subprocess.run(['git','bundle','create',str(history),'HEAD'],cwd=ROOT,check=True)
        with tarfile.open(archive,'w') as tar:
            for p in sourcefiles:tar.add(ROOT/p,arcname='release/'+p,recursive=False)
            tar.add(history,arcname='history.bundle',recursive=False)
            tar.add(args.report/'source-manifest.json',arcname='source-manifest.json')
        run('copy-input',docker('cp',str(archive),setup+':/work/source.tar'))
    run('materialize',docker('exec',setup,'sh','-ec','cd /work && tar --no-same-owner -xf source.tar && git clone --quiet --no-checkout history.bundle history && cp -a history/.git release/.git && rm -rf history history.bundle && mkdir -p reports release/storage/framework/cache release/storage/framework/sessions release/storage/framework/views release/storage/logs release/bootstrap/cache && chmod -R u+rwX release/storage release/bootstrap/cache'))
    run('verify-input',docker('exec','-w','/work/release',setup,'python3','-c',"import json,pathlib,hashlib; m=json.load(open('/work/source-manifest.json')); assert all(hashlib.sha256(pathlib.Path(x['path']).read_bytes()).hexdigest()==x['sha256'] for x in m['files']); print('Verified',len(m['files']),'source files')"))
    install='mkdir -p /work/browsers && composer install --no-interaction --prefer-dist --optimize-autoloader && npm ci --ignore-scripts && npm ci --prefix tests/Deployment/styles-qa --ignore-scripts'
    if not args.backend_only:install+=' && node node_modules/@playwright/test/cli.js install chromium && node tests/Deployment/styles-qa/node_modules/@playwright/test/cli.js install chromium'
    run('install-locked-dependencies',docker('exec','-e','PLAYWRIGHT_BROWSERS_PATH=/work/browsers','-e','APP_ENV=testing','-e','APP_KEY=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','-e','APP_MAINTENANCE_DRIVER=file','-e','DB_CONNECTION=sqlite','-e','DB_DATABASE=:memory:','-e','CACHE_STORE=array','-e','SESSION_DRIVER=array','-e','QUEUE_CONNECTION=sync','-w','/work/release',setup,'sh','-ec',install))
    run('prepare-isolated-upgrade-dependencies',docker('exec','-e','RELEASE_DISPOSABLE_TESTS=1','-e','RELEASE_DEPENDENCY_SETUP=1','-w','/work/release',setup,'python3','tests/Deployment/linux_vendor.py','setup','--destination','/work/release-dependencies'))
    run('prepare-production-dependencies',docker('exec','-e','RELEASE_DISPOSABLE_TESTS=1','-e','RELEASE_PRODUCTION_SETUP=1','-w','/work/release',setup,'python3','tests/Deployment/linux_package.py','setup','--destination','/work/production-dependencies'))
    run('copy-dependency-pair-evidence',docker('exec',setup,'sh','-ec','mkdir -p /work/reports/upgrade-dependencies && cp /work/release-dependencies/setup-evidence.json /work/reports/upgrade-dependency-setup.json && cp /work/release-dependencies/baseline/dependency-receipt.json /work/reports/upgrade-dependencies/baseline-receipt.json && cp /work/release-dependencies/candidate/dependency-receipt.json /work/reports/upgrade-dependencies/candidate-receipt.json'))
    run('prepare-reviewed-font-cache',docker('exec','-e','RELEASE_DISPOSABLE_TESTS=1','-e','RELEASE_FONT_SETUP=1','-e','RELEASE_REPORT_DIR=/work/reports','-w','/work/release',setup,'node','tests/Deployment/font-cache.mjs','setup'))
    run('copy-runtime-evidence',docker('exec',setup,'sh','-ec','cp -a /opt/runtime-evidence /work/reports/runtime && du -sh /work/release/vendor /work/release/node_modules /work/release/tests/Deployment/styles-qa/node_modules /work/browsers > /work/reports/dependency-sizes.txt'))
    run('prepare-synthetic-ownership',docker('exec',setup,'sh','-ec','mkdir -p /work/home && chown -R 1000:1000 /work'))
    run('stop-download-environment',docker('stop',setup))
    create(mysql,MYSQL,network,['-e','MYSQL_ROOT_PASSWORD=security-test-only','-e','MYSQL_DATABASE=fokuscloud_security'])
    create(redis,REDIS,'container:'+mysql)
    for attempt in range(90):
        p=subprocess.run(docker('exec',mysql,'mysqladmin','ping','-h127.0.0.1','-uroot','--password=security-test-only'),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        if p.returncode==0:break
        time.sleep(2)
    else:raise RuntimeError('Disposable MySQL did not start')
    env={'RELEASE_DISPOSABLE_TESTS':'1','RELEASE_REPORT_DIR':'/work/reports','PLAYWRIGHT_BROWSERS_PATH':'/work/browsers','CI':'true','APP_ENV':'testing','APP_DEBUG':'false','APP_KEY':'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','DB_CONNECTION':'mysql','DB_HOST':'127.0.0.1','DB_PORT':'3306','DB_DATABASE':'fokuscloud_security','DB_USERNAME':'root','DB_PASSWORD':'security-test-only','REDIS_HOST':'127.0.0.1','REDIS_PORT':'6379','CACHE_STORE':'array','SESSION_DRIVER':'array','QUEUE_CONNECTION':'sync','MAIL_MAILER':'array','BCRYPT_ROUNDS':'4','LAW_TASKS_ENABLED':'false'}
    env.update(RELEASE_DEPENDENCY_ROOT='/work/release-dependencies',HOME='/work/home',PYTHONDONTWRITEBYTECODE='1',RELEASE_CACHE_STORE=CACHE_STORE,CACHE_STORE=CACHE_STORE,CACHE_LIMITER=CACHE_STORE,SESSION_DRIVER='database')
    extra=['--mount','type=volume,src='+volume+',dst=/work','--user','1000:1000','-w','/work/release']
    for key,value in env.items():extra+=['-e',key+'='+value]
    create(test,args.image,'container:'+mysql,extra)
    run('namespace-isolation',docker('exec',test,'python3','-c',"import socket; s=socket.socket(); s.settimeout(2); assert s.connect_ex(('1.1.1.1',443)) != 0; print('Outbound connection blocked; loopback services only')"))
    gates=[]
    for label,script,options in [('deploy-guard','test_fpm_guard.py',[]),('deploy-workflow','test_fpm_workflow.py',[]),('publication-gate','test_publication_gate.py',[]),('deploy-integration','test_deploy_candidate.py',[]),('static','linux-static.py',['--backend-only'] if args.backend_only else []),('rsync','linux-rsync.py',[]),('suite-sqlite','linux-release-suite.py',['--driver','sqlite']),('suite-mysql','linux-release-suite.py',['--driver','mysql']),('upgrade-sqlite','linux-upgrade.py',['--driver','sqlite']),('upgrade-mysql','linux-upgrade.py',['--driver','mysql'])]:
        gates.append(run(label,docker('exec',test,'python3','tests/Deployment/'+script,*options),check=False))
    # O lab se limpa pelo trap EXIT; com os rótulos da execução, o que sobrar de um lab morto à força
    # aparece na finalização como recurso não registrado e retém tudo, em vez de vazar calado.
    gates.append(run('idempotency-mysql-lab',['bash',str(ROOT/'tests/Isolated/run-company-idempotency-api-mysql-lab.sh')],check=False,cwd=ROOT,env=dict(os.environ,FOKUS_RELEASE_LAB_LABELS=' '.join(ownership.label_args(run_id,'idempotency-lab')))))
    if (ROOT/'tests/Deployment/linux-http/run-all.py').is_file():
        gates.append(run('http',docker('exec','-e','RELEASE_REPORT_DIR=/work/reports/http',test,'python3','tests/Deployment/linux-http/run-all.py',*(['--concurrency-only'] if args.backend_only else [])),check=False))
    else:raise RuntimeError('HTTP release harness missing; cannot mark gate passed')
    gates.append(run('production-package',docker('exec',test,'python3','tests/Deployment/linux_package.py','validate','--dependency-root','/work/production-dependencies','--destination','/work/production-package','--source-manifest','/work/source-manifest.json','--report','/work/reports/production-package'),check=False))
    gates.append(run('application-canary-scan',docker('exec',test,'node','tools/check-security-canaries.mjs'),check=False))
    gates.append(run('release-canary-scan',docker('exec',test,'python3','tests/Deployment/scan-release-canaries.py','--root','/work/release/storage/logs','--root','/work/reports','--output','/work/reports/security-canary-scan.json'),check=False))
    run('collect-evidence',docker('cp',test+':/work/reports',str(args.report/'container-evidence')))
    # run_id vincula o gate a esta execução; a finalização não confia em gate de execução anterior.
    (args.report/'gate.json').write_text(json.dumps(dict({'passed':all(x==0 for x in gates),'source_sha256':identity,'gate_exit_codes':gates,'backend_only':args.backend_only,'release_passed':False,'scope':'Backend validation only; host-browser aggregate is mandatory; no deploy or HTTPS proof'},run_id=run_id),indent=2))
    if any(gates):raise RuntimeError('Linux gate failed; inspect per-stage evidence')
except BaseException as error:
    run_error=error
    raise
finally:
    for name in reversed(containers):run('stop-'+name.rsplit('-',1)[-1],docker('stop',name),check=False)
    (args.report/'containers-after.txt').write_text(capture('ps','-a','--format','{{.ID}} {{.Names}} {{.Status}}'))
    # REI-174: desfecho gravado por último; parada com saída diferente de zero não é sucesso.
    stopped=all(x['exit_code']==0 for x in results if x['name'].startswith('stop-'))
    outcome='passed' if run_error is None and stopped else ('interrupted' if isinstance(run_error,(KeyboardInterrupt,ownership.Interrupted)) else 'failed')
    ledger.record_outcome(outcome,None if run_error is None else type(run_error).__name__+': '+str(run_error)[:300])
    if args.defer_finalization:
        print('Finalização adiada: recursos parados e retidos para o consumidor; finalize com tests/Deployment/release_resources.py finalize --report <consumidor> --report '+str(args.report),flush=True)
    else:
        # Execução local única: remove os próprios recursos só com sucesso completo.
        final=ownership.finalize(args.report,DOCKER,keep=ownership.keep_requested(args.keep_resources))
if outcome!='passed' or (final is not None and not ownership.acceptable(final)):
    sys.exit(1)
