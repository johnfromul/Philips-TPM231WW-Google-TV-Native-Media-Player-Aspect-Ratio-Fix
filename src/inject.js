// This firmware's ART works with JNI without the high-level Frida Java bridge.
Java.vm.perform(function () {
    const env = Java.vm.getEnv().handle;
    const table = env.readPointer();

    function jni(index, returnType, parameters) {
        const address = table.add(index * Process.pointerSize).readPointer();
        return new NativeFunction(address, returnType, ['pointer', ...parameters]);
    }

    const findClass = jni(6, 'pointer', ['pointer']);
    const pushLocalFrame = jni(19, 'int', ['int']);
    const popLocalFrame = jni(20, 'pointer', ['pointer']);
    const construct = jni(30, 'pointer', ['pointer', 'pointer', 'pointer']);
    const getObjectClass = jni(31, 'pointer', ['pointer']);
    const getMethod = jni(33, 'pointer', ['pointer', 'pointer', 'pointer']);
    const callObject = jni(36, 'pointer', ['pointer', 'pointer', 'pointer']);
    const getStaticMethod = jni(113, 'pointer', ['pointer', 'pointer', 'pointer']);
    const callStaticObject = jni(116, 'pointer', ['pointer', 'pointer', 'pointer']);
    const newString = jni(167, 'pointer', ['pointer']);
    const getString = jni(169, 'pointer', ['pointer', 'pointer']);
    const releaseString = jni(170, 'void', ['pointer', 'pointer']);
    const exceptionCheck = jni(228, 'uchar', []);
    const exceptionDescribe = jni(16, 'void', []);
    const exceptionClear = jni(17, 'void', []);
    const utf8 = Memory.allocUtf8String;
    const nullPointer = ptr(0);

    function checked(value, operation) {
        if (exceptionCheck(env)) {
            exceptionDescribe(env);
            exceptionClear(env);
            throw new Error(operation + ' threw a Java exception');
        }
        if (value.isNull()) throw new Error(operation + ' returned null');
        return value;
    }

    function jvalues(values) {
        if (values.length === 0) return nullPointer;
        const array = Memory.alloc(values.length * 8);
        values.forEach((value, index) => {
            const slot = array.add(index * 8);
            slot.writeU64(0);
            if (typeof value === 'number') slot.writeS32(value);
            else slot.writePointer(value);
        });
        return array;
    }

    function clazz(name) {
        return checked(findClass(env, utf8(name)), name);
    }

    function invoke(receiver, name, signature, ...values) {
        const type = checked(getObjectClass(env, receiver), name + ' receiver');
        const method = checked(getMethod(env, type, utf8(name), utf8(signature)), name);
        return checked(callObject(env, receiver, method, jvalues(values)), name);
    }

    function invokeStatic(type, name, signature, ...values) {
        const method = checked(getStaticMethod(env, type, utf8(name), utf8(signature)), name);
        return checked(callStaticObject(env, type, method, jvalues(values)), name);
    }

    function string(text) {
        return checked(newString(env, utf8(text)), 'NewStringUTF');
    }

    if (pushLocalFrame(env, 32) !== 0) {
        if (exceptionCheck(env)) exceptionClear(env);
        throw new Error('Could not allocate JNI local frame');
    }

    try {
        const application = invokeStatic(clazz('android/app/ActivityThread'), 'currentApplication',
            '()Landroid/app/Application;');
        const parent = invoke(application, 'getClassLoader', '()Ljava/lang/ClassLoader;');
        const bytes = invokeStatic(clazz('android/util/Base64'), 'decode', '(Ljava/lang/String;I)[B', string(dexBase64), 0);
        const buffer = invokeStatic(clazz('java/nio/ByteBuffer'), 'wrap', '([B)Ljava/nio/ByteBuffer;', bytes);
        const loaderType = clazz('dalvik/system/InMemoryDexClassLoader');
        const signature = utf8('(Ljava/nio/ByteBuffer;Ljava/lang/ClassLoader;)V');
        const constructor = checked(getMethod(env, loaderType, utf8('<init>'), signature), 'DEX loader constructor');
        const loader = checked(construct(env, loaderType, constructor, jvalues([buffer, parent])), 'DEX loader');
        const helper = invoke(loader, 'loadClass', '(Ljava/lang/String;)Ljava/lang/Class;',
            string('local.tv.philips.aspect.AspectFix'));
        const result = invokeStatic(helper, 'install', '(Landroid/app/Application;)Ljava/lang/String;', application);
        const chars = checked(getString(env, result, nullPointer), 'GetStringUTFChars');
        try {
            send('PhilipsAspectFix ' + chars.readUtf8String());
        } finally {
            releaseString(env, result, chars);
        }
    } finally {
        popLocalFrame(env, nullPointer);
    }
});
