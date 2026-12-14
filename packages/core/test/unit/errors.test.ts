import {expect} from 'chai'
import {
  canRetryHttpCall,
  getRetryDelay,
  HttpError,
  RequestTimedOutError,
  AbortError,
  IllegalArgumentError,
  RetriableDecision,
} from '../../src/errors'

describe('errors', () => {
  describe('have standard error properties', () => {
    const pairs: {error: Error; name: string}[] = [
      {error: new HttpError(200, 'OK'), name: 'HttpError'},
      {error: new IllegalArgumentError('Not OK'), name: 'IllegalArgumentError'},
      {error: new RequestTimedOutError(), name: 'RequestTimedOutError'},
      {error: new AbortError(), name: 'AbortError'},
    ]
    pairs.forEach(({error, name}) => {
      describe(`${name}`, () => {
        it('has descriptive name property', () => {
          expect(error.name).equals(name)
        })
        it('has message property', () => {
          expect(error.message).is.not.empty
        })
        it('has expected toString', () => {
          expect(error.toString()).matches(new RegExp(`^${name}:.*`))
        })
      })
    })
  })
  describe('message property is defined', () => {
    expect(new HttpError(200, 'OK').message).is.not.empty
    expect(new IllegalArgumentError('Not OK').message).is.not.empty
    expect(new RequestTimedOutError().message).is.not.empty
    expect(new AbortError().message).is.not.empty
  })
  describe('HttpError message', () => {
    const jsonError = (body: string): HttpError =>
      new HttpError(400, 'Bad Request', body, undefined, 'application/json')
    const statusAndBody = (body: string): string => `400 Bad Request : ${body}`
    it('is taken from the json message property', () => {
      const error = jsonError('{"code":"invalid","message":"mymsg"}')
      expect(error.message).equals('mymsg')
      expect(error.code).equals('invalid')
      expect(error.json).deep.equals({code: 'invalid', message: 'mymsg'})
    })
    it('is taken from a string json error property', () => {
      const error = jsonError('{"error":"database not found"}')
      expect(error.message).equals('database not found')
      expect(error.code).is.undefined
      expect(error.json).deep.equals({error: 'database not found'})
    })
    it('prefers the json message property over the error property', () => {
      expect(jsonError('{"message":"mymsg","error":"myerr"}').message).equals(
        'mymsg'
      )
    })
    it('is taken from the json error property when message is empty', () => {
      expect(jsonError('{"message":"","error":"myerr"}').message).equals(
        'myerr'
      )
    })
    it('is the status and body when the json error property is not a string', () => {
      const bodies = [
        '{"error":{"message":"denied"}}',
        '{"error":["denied"]}',
        '{"error":123}',
        '{"error":null}',
        '{"error":""}',
        '{"error":true}',
        '{"code":"invalid"}',
        'null',
        '"just a string"',
        '[{"error":"denied"}]',
      ]
      bodies.forEach((body) => {
        const error = jsonError(body)
        expect(error.message, body).equals(statusAndBody(body))
        expect(error.message, body).is.a('string')
      })
    })
    it('is the status and body when the body is not a json', () => {
      const body = '{"error":"denied"'
      expect(jsonError(body).message).equals(statusAndBody(body))
      expect(
        new HttpError(400, 'Bad Request', body, undefined, 'text/plain').message
      ).equals(statusAndBody(body))
    })
    it('is the supplied message when available', () => {
      expect(
        new HttpError(
          400,
          'Bad Request',
          '{"error":"denied"}',
          undefined,
          'application/json',
          'supplied'
        ).message
      ).equals('supplied')
    })
  })
  describe('HttpError Headers Property is defined', () => {
    expect(
      new HttpError(200, 'OK', 'body', '10', 'text/plain', 'message', {
        header: 'value',
      }).headers
    ).is.deep.equal({header: 'value'})
  })
  describe('retriable errors', () => {
    const testSetOK = [
      new HttpError(503, 'Service Unavailable'),
      new HttpError(429, 'Too Many Requests'),
      new RequestTimedOutError(),
      new AbortError(),
      new HttpError(429, 'Too Many Requests', '', '2019-11-02'),
      ((): Error => {
        const err = new Error('Connection reset')
        ;(err as any).code = 'ECONNRESET'
        return err
      })(),
    ]
    testSetOK.forEach((error) => {
      it('retries ' + error, () => {
        expect(canRetryHttpCall(error)).to.be.true
        if (error instanceof HttpError) {
          expect(error.retryAfter()).to.be.equal(0)
        }
      })
    })
    const testSetNotOK = [
      null,
      undefined,
      'whatever',
      new HttpError(400, 'Bad Request', 'this is body'),
      new IllegalArgumentError('illegal argument'),
      new Error(''),
    ]
    testSetNotOK.forEach((error) => {
      it('does not retry ' + error, () => {
        expect(canRetryHttpCall(error)).to.be.false
      })
    })
  })
  describe('retriable decisions', () => {
    const testSet: any[] = [
      {
        error: new HttpError(503, 'Service Unavailable', '', '10'),
        retryAfter: 10,
      },
      {error: new RequestTimedOutError(), retryAfter: 0},
      {error: new AbortError(), retryAfter: 0},
    ]
    testSet.forEach((entry) => {
      it(`retries ${entry.error} in ${entry.retryAfter} ms`, () => {
        expect((entry.error as RetriableDecision).retryAfter()).to.be.equal(
          entry.retryAfter
        )
      })
    })
    const testSetNotOK = [
      null,
      undefined,
      'whatever',
      new HttpError(400, 'Bad Request', 'this is body'),
      new IllegalArgumentError('illegal argument'),
      new Error(''),
    ]
    testSetNotOK.forEach((error) => {
      it('does not retry ' + error, () => {
        expect(canRetryHttpCall(error)).to.be.false
      })
    })
  })
  describe('retriable delay', () => {
    const testSet: any[] = [
      {
        error: new HttpError(503, 'Service Unavailable', '', '10'),
        retryAfter: 10,
      },
      {error: new RequestTimedOutError(), retryAfter: 0},
      {error: new AbortError(), retryAfter: 0},
      {error: new Error(), retryAfter: 0},
      {error: '', retryAfter: 0},
      {error: null, retryAfter: 0},
      {error: undefined, retryAfter: 0},
    ]
    testSet.forEach((entry) => {
      it(`retries ${entry.error} in ${
        entry.retryAfter === -1 ? '>=1' : entry.retryAfter
      } ms`, () => {
        let val = getRetryDelay(entry.error, 1000)
        if (entry.retryAfter === 0) {
          expect(val).to.not.be.lessThan(0)
        } else {
          expect(val).to.be.equal(entry.retryAfter)
        }
        val = getRetryDelay(entry.error, 0)
        expect(val).to.be.equal(entry.retryAfter)
        val = getRetryDelay(entry.error)
        expect(val).to.be.equal(entry.retryAfter)
      })
    })
  })
})
