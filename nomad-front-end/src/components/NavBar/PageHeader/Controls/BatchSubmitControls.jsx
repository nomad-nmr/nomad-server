import React, { Fragment } from 'react'
import { Button, Checkbox, message, Modal, Tooltip } from 'antd'
import moment from 'moment'
import { CSVLink } from 'react-csv'
import { CloudDownloadOutlined } from '@ant-design/icons'

import nightIcon from '../../../../assets/night-mode.svg'

import classes from '../PageHeader.module.css'

const BatchSubmitControls = props => {
  const { accessLevel, authToken, grpName } = props.user

  let activeRack = {}

  const { selectedSlots } = props

  if (props.activeRackId) {
    activeRack = props.racksData.find(rack => rack._id === props.activeRackId)
  }

  let selectedSamples = []
  if (selectedSlots && activeRack.samples) {
    selectedSamples = activeRack.samples.filter(sample => selectedSlots.includes(sample.slot))
  }

  const onCloseRack = () => {
    Modal.confirm({
      title: `Close Rack ${activeRack.title}`,
      content: <p>{`Are you sure that you want to close the active rack`}</p>,
      onOk() {
        props.closeRackHandler(props.activeRackId, authToken)
      }
    })
  }
  const onDeleteRack = () => {
    const rackNotCompleted = activeRack.samples.find(sample => sample.status !== 'Archived')
    if (rackNotCompleted) {
      return Modal.confirm({
        title: `Delete Rack ${activeRack.title}`,
        content: (
          <div>
            <p>The rack still contains sample that have not been archived!</p>
            <p style={{ fontWeight: 600 }}>Are you sure that you want to delete it?</p>
          </div>
        ),
        onOk() {
          props.deleteRackHandler(props.activeRackId, authToken)
        }
      })
    }
    props.deleteRackHandler(props.activeRackId, authToken)
  }

  const addSampleHandler = () => {
    if (!authToken) {
      props.openAuthModal()
    }
    // This check is to prevent users with access levels 'admin' or 'admin-b' from submitting samples to racks that do not belong to their group
    // if (
    //   (accessLevel === 'admin' || accessLevel === 'admin-b') &&
    //   activeRack.group &&
    //   activeRack.group.groupName !== grpName
    // ) {
    //   return Modal.error({
    //     title: 'Rack belongs to a different group',
    //     content: 'Submitting to a rack that does not belong to your own group is forbidden'
    //   })
    // }
    props.toggleAddSample()
  }

  const bookHandler = () => {
    const bookDisabled = selectedSamples.find(sample => sample.status)
    if (bookDisabled) {
      return message.error('Some selected samples have been already booked')
    }
    if (selectedSlots.length === 0) {
      return message.warning('No slots have been selected!')
    }

    const { rackType, sampleJet } = activeRack

    if (rackType === 'Instrument' && !sampleJet) {
      props.bookSamplesHandler(
        { rackId: activeRack._id, slots: selectedSlots, night: props.bookNight },
        authToken
      )
    } else if (rackType === 'Instrument' && sampleJet) {
      props.toggleSampleJetModal()
    } else {
      props.toggleBookSamples()
    }
  }

  const areAllSamplesBooked = () => {
    let allBooked = true
    selectedSamples.forEach(sample => {
      if (sample.status !== 'Booked') {
        allBooked = false
      }
    })
    return allBooked
  }

  const submitHandler = () => {
    if (selectedSlots.length === 0) {
      return message.warning('No slots have been selected!')
    }
    if (!areAllSamplesBooked()) {
      return message.error('You can only submit samples with "Booked" status')
    }

    let totalExpT = 0
    const selectedSamples = activeRack.samples.filter(sample => selectedSlots.includes(sample.slot))
    selectedSamples.forEach(sample => {
      console.log(sample)
      totalExpT += moment.duration(sample.expTime, 'HH,mm,ss').asSeconds()
    })

    Modal.confirm({
      title: 'Batch Submit',
      content: `You are submitting ${selectedSamples.length} sample${
        selectedSamples.length > 1 ? 's' : ''
      } with estimated total experimental time of ${moment
        .duration(totalExpT, 'second')
        .format('HH:mm:ss', { trim: false })} excluding overhead time`,
      onOk() {
        props.submitSamplesHandler({ rackId: props.activeRackId, slots: selectedSlots }, authToken)
      }
    })
  }

  const resubmitHandler = () => {
    if (selectedSlots.length === 0) {
      return message.warning('No slots have been selected!')
    }
    if (selectedSamples.some(sample => sample.status !== 'Error')) {
      return message.error('Only samples with "Error" status can be resubmitted')
    }
    props.resubmitSamplesHandler({ rackId: props.activeRackId, slots: selectedSlots }, authToken)
  }

  const cancelHandler = () => {
    if (selectedSlots.length === 0) {
      return message.warning('No slots have been selected!')
    }
    if (!areAllSamplesBooked()) {
      return message.error('You can only cancel samples with "Booked" status')
    }
    Modal.warning({
      title: 'Warning',
      content: (
        <p>Canceled holders will be available to reuse after shor delay of about 2 minutes</p>
      )
    })
    props.cancelSamplesHandler({ rackId: props.activeRackId, slots: selectedSlots }, authToken)
  }

  //columns mirror RackTable plus details from the expanded row
  const buildCsvData = rack => {
    if (!rack.samples || rack.samples.length === 0) {
      return []
    }
    const header = ['Slot', 'Username', 'Full Name', 'Group', 'Solvent', 'Title']
    if (rack.sampleIdOn) header.push('Sample ID')
    if (!rack.isOpen) header.push('Instrument', 'Holder', 'Status', 'Queue')
    header.push('Exp Count', 'ExpT', 'Added at', 'Parameter Sets [Parameters]', 'Dataset Name')

    const rows = [...rack.samples]
      .sort((a, b) => a.slot - b.slot)
      .map(sample => {
        const { user = {} } = sample
        const row = [
          rack.sampleJet ? sample.wellPosition : sample.slot,
          user.username,
          user.fullName,
          user.groupName,
          sample.solvent,
          sample.title
        ]
        if (rack.sampleIdOn) row.push(sample.tubeId || 'N/A')
        if (!rack.isOpen) {
          row.push(
            sample.instrument ? sample.instrument.name : 'N/A',
            sample.holder || 'N/A',
            sample.status || 'N/A',
            sample.night ? 'Night' : 'Day'
          )
        }
        const exps = sample.exps || []
        row.push(
          exps.length,
          sample.expTime,
          sample.addedAt ? moment(sample.addedAt).format('HH:mm') : 'N/A',
          exps.map(exp => `${exp.paramSet} [${exp.params}]`).join('; '),
          sample.dataSetName || 'N/A'
        )
        return row
      })

    return [header, ...rows]
  }

  const canDeleteRack = activeRack.restrictDelete
    ? accessLevel === 'admin'
    : accessLevel === 'admin' || accessLevel === 'admin-b'

  return (
    <div className={classes.ExtraContainer}>
      {(accessLevel === 'admin' || accessLevel === 'admin-b') && (
        <Button
          size='small'
          className={classes.Button}
          type='primary'
          onClick={() => {
            props.toggleAddRackModal()
          }}
        >
          Open Rack
        </Button>
      )}
      {activeRack.isOpen && (
        <Button
          size='small'
          className={classes.Button}
          type='primary'
          onClick={() => addSampleHandler()}
        >
          Add Sample
        </Button>
      )}

      {(accessLevel === 'admin' || accessLevel === 'admin-b') && activeRack.isOpen ? (
        <Button size='small' className={classes.Button} onClick={() => onCloseRack()} danger>
          Close Rack
        </Button>
      ) : null}

      {(accessLevel === 'admin' || accessLevel === 'admin-b') && !activeRack.isOpen ? (
        <Fragment>
          <Tooltip placement='bottom' title='Book selected samples/slots'>
            <Button size='small' className={classes.Button} onClick={() => bookHandler()}>
              Book
            </Button>
          </Tooltip>
          <Tooltip placement='bottom' title='Book selected samples into night queue'>
            <Checkbox
              className={classes.Button}
              style={{ alignItems: 'center' }}
              checked={props.bookNight}
              onChange={e => props.setBookNight(e.target.checked)}
            >
              <img src={nightIcon} style={{ height: '18px', display: 'block' }} alt='night icon' />
            </Checkbox>
          </Tooltip>
          <Tooltip placement='bottom' title='Submit selected samples/slots'>
            <Button
              size='small'
              type='primary'
              className={classes.Button}
              onClick={() => submitHandler()}
            >
              Submit
            </Button>
          </Tooltip>
          <Tooltip placement='bottom' title='Resubmit selected samples/slots'>
            <Button size='small' className={classes.Button} onClick={() => resubmitHandler()}>
              Resubmit
            </Button>
          </Tooltip>
          <Tooltip placement='bottom' title='Cancel booking for selected slots'>
            <Button size='small' className={classes.Button} onClick={() => cancelHandler()} danger>
              Cancel
            </Button>
          </Tooltip>
        </Fragment>
      ) : null}

      {canDeleteRack && !activeRack.isOpen ? (
        <Button
          size='small'
          className={classes.Button}
          type='primary'
          onClick={onDeleteRack}
          danger
        >
          Delete Rack
        </Button>
      ) : null}

      {activeRack._id && !activeRack.isOpen ? (
        <CSVLink
          aria-disabled={!activeRack.samples?.length}
          style={{ display: 'flex' }}
          data={buildCsvData(activeRack)}
          filename={`Rack ${activeRack.title} ${moment().format('DD-MM-YY HH_mm')}.csv`}
        >
          <Tooltip placement='bottom' title='Download active rack data as CSV'>
            <Button
              size='small'
              className={classes.Button}
              disabled={!activeRack.samples?.length}
              icon={<CloudDownloadOutlined />}
            >
              CSV
            </Button>
          </Tooltip>
        </CSVLink>
      ) : null}
    </div>
  )
}

export default BatchSubmitControls
